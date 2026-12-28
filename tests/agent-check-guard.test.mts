// Tests of scripts/agent-check-guard.mjs, the PreToolUse hook that refuses a
// plain `gh pr merge` (GRIM-353). The seam is decide(): the hook input in, a
// refusal or null out. Further tests spawn the script as each harness does.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decide, MERGE_REFUSAL } from '../scripts/agent-check-guard.mjs';
import { HANG_MS } from '../brigade/service/wait.mts';
import { root } from './helpers.mts';

const ask = (command: string, tool = 'Bash') => decide({ tool_name: tool, tool_input: { command }, cwd: '/work' });

// Each is a real way to start the merge, and a miss passes falsely. The rule
// finds `gh` anywhere in a segment, so the separators have no space around them:
// one the reader no longer splits on then hides the `gh`.
const MERGES = [
  'gh pr merge 71 --squash',
  'gh pr merge 71 --squash --match-head-commit 3f9c1a7d52e84b60a91c0d7e5b2f48a6c13d9e70',
  'gh -R acme/app pr merge 71',
  'cd repo&&gh pr merge',
  'cd repo;gh pr merge 71',
  'echo y|gh pr merge 71',
  'git status\ngh pr merge 71',
  'npm ls&gh pr merge 71',
  '& gh pr merge 71',
  '(gh pr merge 71)',
  'if ($true) {gh pr merge 71}',
  'gh 2>&1 pr merge 71 | tail -5',
  'GH_PAGER= gh pr merge 71',
  '"C:\\Program Files\\GitHub CLI\\gh.exe" pr merge 71',
  "& 'gh' pr merge 71",
  '/usr/bin/gh pr merge 71 --auto',
  'node "$HOME/.pact/tools/gh-app.mjs" gh --provider claude -R acme/app -- pr merge 71 --squash',
];
test('a plain gh pr merge is refused, in each form and each shell (GRIM-353)', () => {
  for (const command of MERGES) {
    for (const tool of ['Bash', 'PowerShell']) assert.deepEqual(ask(command, tool), { reason: MERGE_REFUSAL }, `${tool}: ${command}`);
  }
});

test('a line continuation joins the two lines, in the shell that has it', () => {
  assert.ok(ask('gh pr \\\nmerge 71'));
  assert.ok(ask('gh pr `\nmerge 71', 'PowerShell'));
});

test('PowerShell does not escape a quote with a backslash, so a path ending in one closes its quote', () => {
  assert.ok(ask('Set-Location "C:\\x\\"; gh pr merge 71', 'PowerShell'));
});

test('an unclosed quote is tokenised to its end', () => {
  assert.ok(ask('gh pr merge 71 --body "unclosed'));
});

test('the stack merge, the async merge and words about a merge pass (GRIM-353)', () => {
  for (const command of [
    'gh stack merge 959 --yes --squash',
    'gh api -X PUT repos/acme/app/pulls/71/merge-async -f merge_method=squash -f sha=3f9c1a7',
    'gh pr view 71 --json state',
    'gh pr list --search "pr merge"',
    'git commit -m "never gh pr merge"',
    'git commit -m "a 5\\" rule; gh pr merge 71"',
    'git merge origin/main',
    'echo pr merge',
    'gh pr view 71 && echo pr merge',
    'gh pr view 71\necho pr merge',
    "cat <<'X'\ngh pr merge 71\nX",
    "gh issue comment 1 --body @'\nit's\ngh pr merge 71\n'@",
    '',
  ]) assert.equal(ask(command), null, command);
});

test('a tool other than the two shells, and input that is not a command, pass', () => {
  assert.equal(ask('gh pr merge 71', 'Read'), null);
  assert.equal(decide({ tool_name: 'Bash', tool_input: {} }), null);
  assert.equal(decide({ tool_name: 'Bash', tool_input: { command: 7 } }), null);
  assert.equal(decide(null), null);
  assert.equal(decide('gh pr merge 71'), null);
});

test('the merge refusal says what failed, then a NEXT: step naming both merges (GRIM-353)', () => {
  const [refused, next] = MERGE_REFUSAL.split(' NEXT: ');
  assert.match(refused, /^Refused: `gh pr merge`/);
  assert.ok(next.includes('gh stack merge <top-pr> --yes --squash'));
  assert.ok(next.includes('/merge-async -f merge_method=squash -f sha=<full sha>'));
});

// The script as Claude Code runs it.
const guard = join(root, 'scripts', 'agent-check-guard.mjs');
const hook = (input: unknown) => spawnSync(process.execPath, [guard], {
  input: typeof input === 'string' ? input : JSON.stringify(input),
  encoding: 'utf8',
  timeout: HANG_MS,
});
const call = (command: string, tool = 'Bash') => ({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: { command }, cwd: root });

test('the script prints the documented refusal, with nothing from the command in it, and exits 0', () => {
  for (const tool of ['Bash', 'PowerShell']) {
    const r = hook(call('gh pr merge 71 --body SECRET_TOKEN_abc123', tool));
    assert.equal(r.status, 0);
    assert.equal(r.stderr, '');
    assert.deepEqual(JSON.parse(r.stdout), {
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: MERGE_REFUSAL },
    });
  }
});

test('every pass is silent: exit 0, nothing on either stream', () => {
  for (const input of [
    call('ls -la'),
    { tool_name: 'Read', tool_input: { file_path: 'x' } },
    '{"tool_name": "Bash", "tool_input": {"command": "SECRET_TOKEN_abc123',
    'not json at all SECRET_TOKEN_abc123',
    '',
    'null',
  ]) {
    const r = hook(input);
    assert.deepEqual([r.status, r.stdout, r.stderr], [0, '', ''], JSON.stringify(input));
  }
});

test('the script holds no explicit decision other than the refusal', () => {
  // An explicit allow from a hook skips the owner's permission prompt, so the
  // script holds no such word, nor the other answers a hook can give.
  const source = readFileSync(guard, 'utf8');
  for (const word of ['allow', 'ask', 'updatedInput', 'additionalContext']) {
    assert.doesNotMatch(source, new RegExp(`['"\`]${word}['"\`]`), word);
  }
});

// Codex and Antigravity (GRIM-410). Codex names every shell `Bash`, and
// Antigravity runs PowerShell on Windows, so both read a command in either
// shell's grammar.
test('Codex reads a command in either shell, so a PowerShell-only form is refused', () => {
  const input = { tool_name: 'Bash', tool_input: { command: 'gh pr `\nmerge 71' } };
  assert.equal(decide(input), null);
  assert.deepEqual(decide(input, { harness: 'codex' }), { reason: MERGE_REFUSAL });
});

test('Antigravity\'s shell tools are read, and its other tools pass', () => {
  const ag = (name: string, args: object) => decide({ toolCall: { name, args } }, { harness: 'antigravity' });
  assert.deepEqual(ag('run_command', { CommandLine: 'gh pr merge 71' }), { reason: MERGE_REFUSAL });
  assert.deepEqual(ag('run_command', { CommandLine: 'gh pr `\nmerge 71' }), { reason: MERGE_REFUSAL });
  assert.deepEqual(ag('send_command_input', { Input: 'gh pr `\nmerge 71' }), { reason: MERGE_REFUSAL });
  assert.deepEqual(ag('manage_task', { Input: 'gh pr merge 71' }), { reason: MERGE_REFUSAL });
  assert.equal(ag('run_command', { CommandLine: 'gh pr view 71' }), null);
  assert.equal(ag('view_file', { CommandLine: 'gh pr merge 71' }), null);
});

// The wiring as each harness runs it: the hook file's matcher and command,
// run by a shell from a folder below the repository root.
const wired = [
  ['.codex/hooks.json', j => j.hooks, 'Bash', { tool_name: 'Bash', tool_input: { command: 'gh pr merge 5' } }, { tool_name: 'Bash', tool_input: { command: 'ls' } },
    out => out.hookSpecificOutput],
  ['.agents/hooks.json', j => j['agent-check-guard'], 'run_command', { toolCall: { name: 'run_command', args: { CommandLine: 'gh pr merge 5' } } }, { toolCall: { name: 'run_command', args: { CommandLine: 'ls' } } },
    out => out],
] satisfies [file: string, entry: (json: any) => any, tool: string, refused: object, passed: object, verdict: (out: any) => any][];
for (const [file, entry, tool, refused, passed, verdict] of wired) {
  test(`${file} refuses in its harness's format, from a folder below the root, and passes the rest silently`, () => {
    const [group] = entry(JSON.parse(readFileSync(join(root, file), 'utf8'))).PreToolUse;
    assert.match(tool, new RegExp(group.matcher));
    const run = (input: unknown) => spawnSync('sh', ['-c', group.hooks[0].command], { cwd: join(root, 'docs', 'agents'), input: JSON.stringify(input), encoding: 'utf8', timeout: HANG_MS });
    const r = run(refused);
    assert.equal(r.status, 0);
    const v = verdict(JSON.parse(r.stdout));
    if (v.permissionDecision) {
      assert.deepEqual(Object.keys(v), ['hookEventName', 'permissionDecision', 'permissionDecisionReason']);
      assert.equal(v.permissionDecision, 'deny');
      assert.equal(v.permissionDecisionReason, MERGE_REFUSAL);
    } else {
      assert.deepEqual(v, { decision: 'deny', reason: MERGE_REFUSAL });
    }
    const p = run(passed);
    assert.deepEqual([p.status, p.stdout, p.stderr], [0, '', '']);
  });
}
