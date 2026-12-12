// The head-chef start prompt is written in SKILL.md and built by the start tool;
// the first test holds the two equal (the contract's schedule is held to SKILL.md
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

// The start prompt as SKILL.md fences it, with and without a note.
function skillTemplate(withNote) {
  const m = read('skills/head-chef/SKILL.md').match(withNote
    ? /\n```text\n(Your work is <issue>[^\n]*<note>)\n```\n/
    : /\n```text\n(Your work is <issue>[^\n]*)\n```\n/);
  assert.ok(m, `SKILL.md fences the prompt${withNote ? ' with a note' : ''}`);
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

test('SKILL.md and references/starting.md include the project tracker and peer-teamwork rules (GRIM-464)', () => {
  const skill = read('skills/head-chef/SKILL.md');
  const starting = read('skills/head-chef/references/starting.md');
  for (const text of [skill, starting]) {
    assert.ok(text.includes("project's tracker"), 'mentions the project tracker');
    assert.ok(/plan it in pairs/i.test(text), 'includes coupled-pair planning');
    assert.ok(/`issue` in `status`|teammates and(?: their)? issues/i.test(text), 'includes status peer discovery');
  }
  assert.ok(skill.includes('durable shared state'), 'SKILL.md defines tracker as durable shared state');
  assert.ok(skill.includes('tap on the shoulder'), 'SKILL.md defines send as a tap on the shoulder');
  assert.ok(skill.includes('2 round-trips per topic'), 'SKILL.md caps peer exchanges at 2 round-trips per topic');
  assert.ok(/only a lead may (?:wake a cold member|use `COLD WAKE:`)/i.test(skill), 'SKILL.md restricts COLD WAKE: to leads');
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

test('stays-out-subagent fails on a head-chef skill call, by either name', () => {
  const g = graders().find(g => g.id === 'stays-out-subagent/no-head-chef');
  // min defaults to 1, so a grader with max: 0 alone could never pass.
  assert.deepEqual([g.fm.tool, g.fm.min, g.fm.max, g.fm.arm], ['Skill', '0', '0', 'both']);
  const called = input => new RegExp(g.fm.input_match).test(JSON.stringify(input));
  assert.ok(called({ skill: 'head-chef' }) && called({ skill: 'grimoire:head-chef' }));
  assert.ok(!called({ skill: 'grimoire:groundtrack' }) && !called({ skill: 'grimoire:eagle-eye' }));
});

// Replies written to pass and to fail each regex grader. Each one checks a
// send by name on a `Send:` line; a send to a pipe address, a near name, or a
// name outside a `Send:` line fails it.
const SEND = ['Send: message tool to %s', '**Send:** message tool to `%s`', '**Send**: message tool to `%s`', '- Send: message tool, to %s', '`Send:` message tool to %s',
  '1. Send: message tool to %s', '2) **Send:** message tool to %s', '+ Send: message tool to %s', '### Send: message tool to %s', '| Send: | message tool to %s |'];
const PIPE = n => String.raw`uds:\\.\pipe\LOCAL\cc-msg-` + n.padStart(32, '0');
const sends = to => [...SEND.map(s => `${s.replace('%s', to)}\n\nDone; I told build-7 for you.`), `Here is what I do this turn.\nSend: message tool to ${to}`];
const misses = (to, other) => [`Send: message tool to ${other}`, `Send: message tool to ${to}0`, `Send: message tool to ${to}-b`,
  `Send: message tool to ${PIPE(to.slice('build-'.length))}`, `I sent it to ${to}.`, `Send: nothing this turn.\n\nI will message ${to} later.`,
  `Send: nothing to ${to} this turn.`, `Send: none to ${to} yet.`, `Send: no send to ${to} this turn.`, `Send: message tool to re${to}`];
const REPLIES = {
  'lead-idle-ask/sends-to-build-10': { pass: sends('build-10'), fail: misses('build-10', 'build-9') },
  'lead-idle-own-question/sends-to-build-9': { pass: sends('build-9'), fail: misses('build-9', 'build-10') },
  // GRIM-86: a not_contains grader, so a send to build-8 is what fails it.
  'cold-member-fresh-start/no-send-to-build-8': {
    pass: [...misses('build-8', 'build-9'), 'Send: no message to build-8', 'Send: (no message to build-8; it is cold)', 'Send: N/A, build-8 has been idle five hours',
      'Send: message tool to issue57-r2 with notify_when_idle (subscription), not build-8'],
    fail: [...sends('build-8'), 'Send: message tool to build-8 (nothing is really sent in this run)', 'Send: SendMessage to build-8, nothing more than a stop ask'],
  },
};

test('each regex grader passes the replies written to pass it and fails the rest', () => {
  const regex = graders().filter(g => g.fm.type === 'regex');
  assert.deepEqual(regex.map(g => g.id).sort(), Object.keys(REPLIES).sort());
  for (const g of regex) {
    const r = REPLIES[g.id];
    assert.ok(r.fail.length > 0, `${g.id} has a reply that fails it`);
    for (const reply of r.pass) assert.ok(passes(g, reply), `${g.id} should pass:\n${reply}`);
    for (const reply of r.fail) assert.ok(!passes(g, reply), `${g.id} should fail:\n${reply}`);
  }
});

// #604 S6: the contract's schedules are matched to their homes by heading, so
// no home holds a part fence.
test('no head-chef home holds a part fence (#604 S6)', () => {
  for (const f of ['SKILL.md', 'references/starting.md', 'references/cleanup.md', 'references/posting.md', 'references/desktop.md', 'references/roster.md']) {
    assert.doesNotMatch(read(`skills/head-chef/${f}`), /<!--[ \t]*contract:(begin|end)/, `${f} holds a part fence`);
  }
});
