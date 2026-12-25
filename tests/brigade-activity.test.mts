// Pure unit tests for live activity labels, parallel call formatting, and
// pinned stage extraction (GRIM-585).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatNow, stageFromMessages, toolLabel } from '../brigade/activity.ts';

test('C1: toolLabel maps every ToolKind to a short safe label', () => {
  assert.equal(toolLabel({ kind: 'read', locations: [{ path: '/home/user/repo/src/code.ts' }] }), 'Reading code.ts');
  assert.equal(toolLabel({ kind: 'read', rawInput: { Path: 'C:\\Users\\alice\\proj\\README.md' } }), 'Reading README.md');
  assert.equal(toolLabel({ kind: 'read' }), 'Reading files');
  assert.equal(toolLabel({ kind: 'edit', rawInput: { file_path: '/a/b/panel.js' } }), 'Editing panel.js');
  assert.equal(toolLabel({ kind: 'edit', rawInput: { TargetFile: 'H:\\src\\view.ts' } }), 'Editing view.ts');
  assert.equal(toolLabel({ kind: 'edit' }), 'Editing files');
  assert.equal(toolLabel({ kind: 'delete', rawInput: { path: '/tmp/old.txt' } }), 'Deleting old.txt');
  assert.equal(toolLabel({ kind: 'delete' }), 'Deleting files');
  assert.equal(toolLabel({ kind: 'move', locations: [{ path: 'docs/new.md' }] }), 'Moving new.md');
  assert.equal(toolLabel({ kind: 'move' }), 'Moving files');
  assert.equal(toolLabel({ kind: 'search', title: 'grep_search' }), 'Searching files');
  assert.equal(toolLabel({ kind: 'search', title: 'WebSearch' }), 'Searching the web');
  assert.equal(toolLabel({ kind: 'fetch' }), 'Fetching a page');
  assert.equal(toolLabel({ kind: 'think' }), 'Thinking');
  assert.equal(toolLabel({ kind: 'switch_mode' }), 'Switching mode');
  assert.equal(toolLabel({ kind: 'other', rawInput: { description: 'checking build status' } }), 'Checking build status');
  assert.equal(toolLabel({ kind: 'other', rawInput: { toolSummary: 'reading config' } }), 'Reading config');
  assert.equal(toolLabel({ kind: 'other' }), 'Working');
});

test('C1: execute uses plain-words descriptions or shell-unwrapped allow-list', () => {
  assert.equal(toolLabel({ kind: 'execute', rawInput: { description: 'running unit tests' } }), 'Running unit tests');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { toolSummary: 'git status check' } }), 'Git status check');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { command: 'bash -lc "athanor run check"' } }), 'Running tests');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { CommandLine: 'pwsh -Command "node --test tests/a.test.mjs"' } }), 'Running tests');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { command: ['cmd', '/c', 'athanor run scan'] } }), 'Running scan');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { command: 'sh -c "git diff --stat"' } }), 'Running git');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { command: 'powershell -NoProfile -Command "tsc --noEmit"' } }), 'Type-checking');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { command: 'pnpm install' } }), 'Running package manager');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { command: 'curl https://secret.example/token=abc' } }), 'Running a command');
});

test('C2: toolLabel never leaks paths, flags, URLs, secrets, or hidden characters', () => {
  assert.equal(toolLabel({ kind: 'read', locations: [{ path: '/Users/secret/keys/..' }] }), 'Reading files');
  assert.equal(toolLabel({ kind: 'read', locations: [{ path: '/Users/secret/.' }] }), 'Reading files');
  assert.equal(toolLabel({ kind: 'read', locations: [{ path: '/Users/secret/\u202eabc.ts' }] }), 'Reading files');
  assert.equal(toolLabel({ kind: 'read', locations: [{ path: 'C:' }] }), 'Reading files');
  assert.equal(toolLabel({ kind: 'read', locations: [{ path: 'C:secret.ts' }] }), 'Reading files');
  assert.equal(toolLabel({ kind: 'read', locations: [{ path: '/a/b/dir/' }] }), 'Reading files');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { description: 'run --token=sk-12345', command: 'echo sk-12345' } }), 'Running a command');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { description: 'fetch https://example.com' } }), 'Running a command');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { description: 'read /home/user/.env' } }), 'Running a command');
  assert.equal(toolLabel({ kind: 'execute', rawInput: { description: 'mySecretToken' } }), 'Running a command');
  assert.equal(toolLabel({ kind: 'other', rawInput: { description: 'rm -rf /tmp/x' } }), 'Working');
  const longName = `${'a'.repeat(60)}.ts`;
  const capped = toolLabel({ kind: 'edit', locations: [{ path: `/home/user/${longName}` }] });
  assert.ok(capped.startsWith('Editing ') && capped.endsWith('…'));
  assert.ok(Array.from(capped.slice('Editing '.length)).length <= 48);
});

test('C1: formatNow picks the newest open call and appends (+N more)', () => {
  assert.equal(formatNow([]), undefined);
  assert.deepEqual(formatNow([{ label: 'Editing a.ts', startedAt: 100 }]), { label: 'Editing a.ts', since: 100 });
  assert.deepEqual(
    formatNow([
      { label: 'Reading a.ts', startedAt: 100 },
      { label: 'Editing b.ts', startedAt: 200 },
      { label: 'Running tests', startedAt: 300 },
    ]),
    { label: 'Running tests (+2 more)', since: 300 },
  );
});

test('C3: stageFromMessages picks newest valid stage line and handles streaming/fences/quotes', () => {
  assert.equal(stageFromMessages([]), undefined);
  assert.equal(stageFromMessages([{ text: 'Just normal text.\n' }]), undefined);

  const msgs = [
    { text: '▸ Stage: Plan (Standard)\nDone.\n' },
    { from: 'owner', text: '▸ Stage: Should Be Ignored\n' },
    {
      text: [
        '```md',
        '▸ Stage: Inside Fence',
        '```',
        '~~~',
        '▸ Stage: Inside Tilde Fence',
        '~~~',
        '> ▸ Stage: Inside Quote',
        '▸ Stage: Build (Standard) · Skill: test-driven-development',
        '▸ Stage: Partial',
      ].join('\n'),
    },
  ];
  assert.equal(stageFromMessages(msgs), 'Build (Standard) · Skill: test-driven-development');
  assert.equal(stageFromMessages(msgs, { includeOpenLine: true }), 'Partial');

  const longStage = `▸ Stage: ${'x'.repeat(150)}\n`;
  const cleaned = stageFromMessages([{ text: longStage }]);
  assert.equal(Array.from(cleaned!).length, 120);
  assert.ok(cleaned!.endsWith('…'));
});
