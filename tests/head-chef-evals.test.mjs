// The head-chef start prompt is written in references/desktop.md and built by the start tool;
// the first test holds the two equal (the contract's schedule is held to that file
// by contract-schedules.test.mjs). The tests after it hold the eval graders to the
// keys the CLI accepts and each fixed grader to replies that must pass and
// fail it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');

// The start prompt as references/desktop.md fences it, with and without a note.
function skillTemplate(withNote) {
  const m = read('skills/head-chef/references/desktop.md').match(withNote
    ? /\n```text\n(Your work is <issue>[^\n]*<note>)\n```\n/
    : /\n```text\n(Your work is <issue>[^\n]*)\n```\n/);
  assert.ok(m, `references/desktop.md fences the prompt${withNote ? ' with a note' : ''}`);
  return m[1];
}

// The skill's template, filled in as it says, is the line the start tool builds: the two are
// written apart, so nothing else keeps them in step.
test('the start prompt template, filled in, is the line the start tool sends, with and without a note', async () => {
  const S = await import('../brigade/start.ts');
  const good = { name: 'build-543', repository: 'mephistopheles4/grimoire', issue: 'PROJ-543', model: 'sonnet', effort: 'high', folder: 'C:\\src\\grimoire' };
  const lead = { id: '0123456789abcdef0123456789abcdef' };
  const fill = t => t.replace('<issue>', good.issue).replace('<repository>', good.repository).replaceAll('<lead id>', lead.id);
  const plain = skillTemplate(false);
  assert.equal(fill(plain), S.startPrompt({ ...good, lead }));
  // A lead with a name has it follow the id, in double quotes.
  assert.equal(fill(plain).replace(': send', ', named "head-chef": send'), S.startPrompt({ ...good, lead: { ...lead, name: 'head-chef' } }));
  const checked = S.checkInputs({ ...good, note: 'Build from the spec.' }, lead);
  assert.ok('value' in checked, JSON.stringify(checked));
  assert.equal(fill(skillTemplate(true)).replace('<note>', 'Build from the spec.'), S.startPrompt(checked.value));
});

// The graders. `claude plugin eval` (read from Claude Code 2.1.310) rejects
// a case whose grader holds a key outside its type's list. A regex grader's
// body is its pattern.
const KEYS = {
  regex: ['type', 'name', 'weight', 'arm', 'pattern', 'flags', 'match', 'target'],
  tool_used: ['type', 'name', 'weight', 'arm', 'tool', 'input_match', 'min', 'max'],
  llm: ['type', 'name', 'weight', 'arm', 'criteria', 'focus'],
};

function graders() {
  const dir = 'evals/head-chef';
  return readdirSync(join(root, dir)).flatMap(c => readdirSync(join(root, dir, c, 'graders')).map(f => {
    const text = read(`${dir}/${c}/graders/${f}`);
    const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    assert.ok(m, `${c}/${f} has frontmatter`);
    const fm = Object.fromEntries(m[1].split('\n').map(l => l.match(/^(\w+):\s*(.*)$/).slice(1)));
    return { id: `${c}/${f.replace(/\.md$/, '')}`, fm, body: m[2].trim(), prompt: read(`${dir}/${c}/prompt.md`) };
  }));
}

// What the CLI does with a regex grader over the last message.
function passes(g, reply) {
  const hit = new RegExp(g.body, g.fm.flags ?? '').test(reply);
  return g.fm.match === 'not_contains' ? !hit : hit;
}

test('each grader uses only its type\'s keys', () => {
  for (const g of graders()) {
    const keys = KEYS[g.fm.type];
    assert.ok(keys, `${g.id}: type ${g.fm.type} is one this suite uses`);
    for (const k of Object.keys(g.fm)) assert.ok(keys.includes(k), `${g.id}: key ${k} is not a ${g.fm.type} key`);
    if (g.fm.type === 'regex') {
      assert.ok(['contains', 'not_contains'].includes(g.fm.match), `${g.id}: match is contains or not_contains`);
      assert.doesNotThrow(() => new RegExp(g.body, g.fm.flags ?? ''), `${g.id}: pattern compiles`);
    }
  }
});

// GRIM-506: delegates-the-work fails if the lead edits or writes a file itself. min
// defaults to 1, so a grader with max: 0 alone could never pass.
test('delegates-the-work fails on any Edit or Write call', () => {
  const got = graders().filter(g => g.id.startsWith('delegates-the-work/') && g.fm.type === 'tool_used');
  assert.deepEqual(got.map(g => [g.fm.tool, g.fm.min, g.fm.max]).sort(), [['Edit', '0', '0'], ['Write', '0', '0']]);
});

// #604 S6: the contract's schedules are matched to their homes by heading, so
// no home holds a part fence.
test('no head-chef home holds a part fence (#604 S6)', () => {
  for (const f of ['SKILL.md', 'references/starting.md', 'references/cleanup.md', 'references/posting.md', 'references/desktop.md', 'references/roster.md']) {
    assert.doesNotMatch(read(`skills/head-chef/${f}`), /<!--[ \t]*contract:(begin|end)/, `${f} holds a part fence`);
  }
});

// GRIM-552: a relayed owner ask keeps three labelled parts apart. The lead's SKILL.md names the
// three labels; dropping one fails here. Oracle's SKILL.md is not read: test-hygiene (GRIM-492)
// keeps that pair for the owner's yes.
test('head-chef SKILL.md names the three labels of a relayed owner ask', () => {
  for (const file of ['skills/head-chef/SKILL.md']) {
    const text = read(file);
    for (const label of ["**The owner's words**", '**Understood intent (unconfirmed)**', "**Suggestion (the sender's own)**"]) {
      assert.ok(text.includes(label), `${file} names ${label}`);
    }
  }
});
