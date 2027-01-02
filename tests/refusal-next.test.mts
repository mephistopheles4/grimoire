// Every refusal names its way out (AGENTS.md, "Refusals"): it says what failed, then, on a
// `NEXT:` line, what to do instead. This holds the Brigade service's tables of refusals and the
// mod's tool refusals to a next step, and reads the service's refusals as a model and the mod do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHAPE_TAIL } from '../brigade/decisions.ts';
import { engineAnswer } from '../brigade/start-run.ts';
import { REFUSED } from '../brigade/voice/tools.ts';
import { MEMBER_GIT } from '../brigade/service/member-git.ts';
import { NEXT as LINT_NEXT } from '../lint/check.mts';
import { NEXT_LINE, NEXT_UNNAMED, nextOf, REFUSAL_NEXTS, REFUSAL_TABLES, refusalText, REFUSALS, SKILL_PAGE_REFUSALS } from '../brigade/service/words.ts';

const root = join(import.meta.dirname, '..');
const source = (file: string) => readFileSync(join(root, file), 'utf8');
/** A next step: one line, a sentence of its own. */
const STEP = /^[A-Z][^\n]*[.]$/;

// Holds brigade-service C90.
test('each table of refusals gives every refusal in it a next step, and no other key', () => {
  for (const [name, whys, nexts] of REFUSAL_TABLES) {
    assert.deepEqual(Object.keys(nexts).sort(), Object.keys(whys).sort(), `${name}: a refusal with no next step, or a step with no refusal`);
    for (const [key, next] of Object.entries(nexts)) {
      assert.match(next, STEP, `${name}.${key}`);
      assert.notEqual(next, NEXT_UNNAMED, `${name}.${key}`);
    }
  }
});

// Holds brigade-service C90.
test("each refusal of the service's git on a member's worktree names its next step (GRIM-547)", () => {
  for (const [key, why] of Object.entries(MEMBER_GIT)) assert.match(why, /^[^\n]+\nNEXT: [A-Z][^\n]*\.$/, key);
});

// Holds brigade-service C90.
test('each refusal of a Claude Code start over ACP has its own next step', () => {
  const keys = ['claudeInstall', 'claudeShape', 'claudeAdapter', 'claudeProgram', 'claudeOld', 'claudeTrust'] as const;
  for (const key of keys) {
    assert.equal(typeof REFUSALS[key], 'string', key);
    assert.equal(nextOf(REFUSALS[key]), REFUSAL_NEXTS[key], key);
    assert.match(REFUSAL_NEXTS[key], STEP, key);
  }
  assert.ok(REFUSAL_TABLES.some(([name]) => name === 'SKILL_PAGE_REFUSALS'), 'SKILL_PAGE_REFUSALS is in REFUSAL_TABLES');
  for (const key of Object.keys(SKILL_PAGE_REFUSALS)) {
    assert.match(refusalText({ refused: SKILL_PAGE_REFUSALS[key as keyof typeof SKILL_PAGE_REFUSALS] }), /\nNEXT: [A-Z][^\n]*\.$/, `SKILL_PAGE_REFUSALS.${key}`);
  }
});

test('GRIM-285 F6: npm\'s launcher with no native program beside it names the missing .exe, and the next step reinstalls the npm package', () => {
  for (const [key, program, pkg] of [['claudeShim', 'claude.exe', '@anthropic-ai/claude-code'], ['codexShim', 'codex.exe', '@openai/codex']] satisfies [keyof typeof REFUSALS, string, string][]) {
    assert.ok(REFUSALS[key].includes(program), key);
    assert.ok(REFUSAL_NEXTS[key].includes(`npm install -g ${pkg}`), key);
    assert.notEqual(REFUSAL_NEXTS[key], REFUSAL_NEXTS[key.replace('Shim', 'Program') as keyof typeof REFUSAL_NEXTS], key);
  }
});

// Holds brigade-service C90.
test('the service prints each refusal of a table with its own next step on the line after it', () => {
  const stepsOf = new Map();
  for (const [, whys, nexts] of REFUSAL_TABLES) for (const [key, why] of Object.entries(whys)) stepsOf.set(why, new Set([...(stepsOf.get(why) ?? []), nexts[key]]));
  for (const [why, steps] of stepsOf) {
    assert.equal(steps.size, 1, `the words "${why}" stand in two tables with two next steps`);
    const [next] = steps;
    assert.equal(nextOf(why), next);
    assert.equal(refusalText({ refused: why }), `Refused: ${why}${why.endsWith('.') ? '' : '.'}${NEXT_LINE}${next}`);
  }
  // Words that no table holds: an input's rule is called again, and any other has a step of last resort.
  assert.equal(refusalText({ refused: 'name: 1 to 64 letters' }), `Refused: name: 1 to 64 letters.${NEXT_LINE}Call again with name changed to keep that rule.`);
  assert.equal(refusalText({ refused: 'something else broke' }), `Refused: something else broke.${NEXT_LINE}${NEXT_UNNAMED}`);
  // A refusal built with its own step keeps it, and `more` stays on the line of what failed.
  assert.equal(refusalText({ refused: `work is over 300 characters. ${SHAPE_TAIL}` }), `Refused: work is over 300 characters. ${SHAPE_TAIL}`);
  assert.equal(refusalText({ refused: REFUSALS.name, more: 'It is taken.' }), `Refused: ${REFUSALS.name}. It is taken.${NEXT_LINE}${REFUSAL_NEXTS.name}`);
});

test("the mod reads the service's refusal and its next step, and an older service's with none", () => {
  const said = (text: string) => engineAnswer({ isError: true, content: [{ type: 'text', text }] });
  assert.deepEqual(said(refusalText({ refused: REFUSALS.config })), { refused: REFUSALS.config, next: REFUSAL_NEXTS.config });
  assert.deepEqual(said(`Refused: ${REFUSALS.config}.`), { refused: REFUSALS.config });
  assert.deepEqual(engineAnswer({ content: [{ type: 'text', text: JSON.stringify({ refused: REFUSALS.name, next: REFUSAL_NEXTS.name }) }] }), { refused: REFUSALS.name, next: REFUSAL_NEXTS.name });
});

test("the voice server's refusals each end with a next step", () => {
  for (const [key, text] of Object.entries(REFUSED)) {
    const [what, next, ...rest] = text.split(NEXT_LINE);
    assert.equal(rest.length, 0, key);
    assert.ok(what !== '' && !what.includes('\n'), key);
    assert.match(next ?? '', STEP, key);
  }
});

// --- the mod's own tools (brigade/mod/, brigade/register.tsx, brigade/warning.tsx) ----------

// A file of the mod that gains a refusal goes in this list, or in the deny scan's below.
const TOOL_FILES = [
  'brigade/mod/roster-tool.ts', 'brigade/mod/log-tool.ts', 'brigade/mod/level-tool.ts',
  'brigade/mod/context-tool.ts', 'brigade/mod/start-tool.ts', 'brigade/mod/stop-tool.ts',
];

/** Where the quote, template or bracket that opens at `at` closes. */
function closing(text: string, at: number) {
  const open = text[at];
  if (open === "'" || open === '"') {
    for (let i = at + 1; i < text.length; i++) {
      if (text[i] === '\\') i++;
      else if (text[i] === open) return i;
    }
  } else if (open === '`') {
    for (let i = at + 1; i < text.length; i++) {
      if (text[i] === '\\') i++;
      else if (text[i] === '`') return i;
      else if (text[i] === '$' && text[i + 1] === '{') i = closing(text, i + 1);
    }
  } else {
    for (let i = at + 1; i < text.length; i++) {
      const c = text[i];
      if (c === "'" || c === '"' || c === '`' || c === '(' || c === '[' || c === '{') i = closing(text, i);
      else if (c === ')' || c === ']' || c === '}') return i;
    }
  }
  throw new Error(`nothing closes what opens at ${at}`);
}

/** The arguments of the call whose parenthesis opens at `at`, as text. */
function argumentsAt(text: string, at: number) {
  const end = closing(text, at);
  const parts = [];
  let from = at + 1;
  for (let i = at + 1; i < end; i++) {
    const c = text[i];
    if (c === "'" || c === '"' || c === '`' || c === '(' || c === '[' || c === '{') i = closing(text, i);
    else if (c === ',') (parts.push(text.slice(from, i).trim()), (from = i + 1));
  }
  parts.push(text.slice(from, end).trim());
  return parts.filter(part => part !== '');
}

const HELPERS = ['refuse', 'refuseLog', 'refuseLevel', 'refuseContext', 'refuseStop', 'refuseStart'];

test("every call of a refusal helper of the mod's tools gives a next step", () => {
  let calls = 0;
  const met = new Set();
  for (const file of TOOL_FILES) {
    const mod = source(file);
    const before = calls;
    for (const found of mod.matchAll(new RegExp(`(?<![\\w.])(${HELPERS.join('|')})\\(`, 'g'))) {
      if (mod.slice(Math.max(0, found.index - 6), found.index) === 'const ') continue;
      const given = argumentsAt(mod, found.index + found[1].length);
      const line = mod.slice(0, found.index).split('\n').length;
      assert.equal(given.length, 2, `${file}:${line}: ${found[1]} is called with ${given.length} argument(s); give it the next step too`);
      met.add(found[1]);
      calls++;
    }
    assert.ok(calls > before, file);
  }
  // A tool that moves out of these files takes its helper along: its new file goes in TOOL_FILES.
  assert.deepEqual(HELPERS.filter(helper => !met.has(helper)), []);
  assert.ok(calls >= 40, `only ${calls} calls were found, so the scan reads the file wrong`);
});

test("every deny of the mod's tools that the mod writes itself holds a NEXT line", () => {
  // The send's denies come from brigade/send.ts, whose own test holds them to a next step.
  const FROM_SEND = new Set(['found.deny', 'cold']);
  assert.ok(SHAPE_TAIL.includes(NEXT_LINE));
  for (const file of [...TOOL_FILES, 'brigade/mod/sends.ts', 'brigade/register.tsx', 'brigade/warning.tsx']) {
    const text = source(file);
    let denies = 0;
    for (const found of text.matchAll(/\bdeny: /g)) {
      const at = found.index + found[0].length;
      const line = text.slice(0, at).split('\n').length;
      const quote = text[at];
      if (quote === "'" || quote === '"' || quote === '`') {
        const literal = text.slice(at, closing(text, at) + 1);
        assert.ok(/\\nNEXT: [A-Z$]/.test(literal) || literal.includes('${SHAPE_TAIL}'), `${file}:${line}: a deny with no NEXT line, or an empty one`);
      } else {
        const named = /^[\w.]+/.exec(text.slice(at))![0];
        assert.ok(FROM_SEND.has(named), `${file}:${line}: a deny of ${named}, which this test cannot read; write it as text with a NEXT line`);
      }
      denies++;
    }
    assert.ok(denies > 0, file);
    // A deny written as `{ deny }` names no text this scan can read.
    const shorthand = /[{,]\s*deny\s*[,}]/.exec(text);
    assert.equal(shorthand, null, `${file}:${shorthand && text.slice(0, shorthand.index).split('\n').length}: a deny written as { deny }; write it as deny: with its text`);
  }
});

test("the test-hygiene lint's refusals each name a next step, and one with no lint folder or with an argument says it last (GRIM-554)", () => {
  for (const [key, next] of Object.entries(LINT_NEXT)) assert.match(next, /^NEXT: [A-Z][^\n]*\.$/, key);
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'GRIMOIRE_LINT_DIR'));
  for (const [args, refusal] of [[[], 'missing'], [['--fix'], 'argument']] satisfies [string[], string][]) {
    const r = spawnSync(process.execPath, [join(root, 'lint', 'check.mts'), ...args], { cwd: root, env, encoding: 'utf8', timeout: 90_000 });
    const lines = `${r.stdout}${r.stderr}`.trim().split(/\r?\n/);
    assert.notEqual(r.status, 0, lines.join('\n'));
    assert.ok(lines.at(-2)!.startsWith(`REFUSED lint/${refusal}: `), lines.join('\n'));
    assert.match(lines.at(-1)!, /^NEXT: [A-Z][^\n]*\.$/, lines.join('\n'));
  }
});

// --- the skills' scripts --------------------------------------------------------------------

test('a refusal from each skill script says what failed, then its next step on the last line', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'refusal-next-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const missing = join(scratch, 'missing.json');
  const notBox = join(scratch, 'not-a-box.json');
  writeFileSync(notBox, '{}');
  // No key, route or endpoint of the audit's, and a home of the test's own.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(TYPESAFE|OPENROUTER|EAGLE_EYE)/i.test(k)));
  Object.assign(env, { HOME: scratch, USERPROFILE: scratch, XDG_CACHE_HOME: scratch });
  const cases = [
    ['skills/contract/scripts/render.mjs', []],
    ['skills/contract/scripts/render.mjs', [missing, '--check']],
    ['skills/eagle-eye/render.mjs', []],
    ['skills/eagle-eye/render.mjs', [missing]],
    ['skills/eagle-eye/audit.mjs', []],
    ['skills/eagle-eye/audit.mjs', [notBox]],
    ['skills/groundtrack/scripts/render.mjs', []],
    ['skills/groundtrack/scripts/render.mjs', [missing, '--check']],
    ['skills/incantation/scripts/setup.mjs', ['bogus']],
    ['skills/incantation/scripts/listen.mjs', ['ask', 'bogus']],
    ['skills/incantation/scripts/listen.mjs', ['bogus']],
    ['skills/incantation/scripts/press.mjs', ['bogus']],
  ] satisfies [string, string[]][];
  for (const [script, args] of cases) {
    const r = spawnSync(process.execPath, [join(root, script), ...args], { cwd: scratch, env, encoding: 'utf8', timeout: 90_000 });
    const said = `${script} ${args.length ? 'with a bad argument' : 'with none'}`;
    assert.notEqual(r.status, 0, said);
    const lines = `${r.stdout}${r.stderr}`.trim().split(/\r?\n/);
    assert.ok(lines.length >= 2 && !lines.at(-2)!.startsWith('NEXT:'), `${said}: what failed comes before its next step\n${lines.join('\n')}`);
    assert.match(lines.at(-1)!, /^NEXT: [A-Z][^\n]*\.$/, `${said}: the last line is its next step\n${lines.join('\n')}`);
  }
});
