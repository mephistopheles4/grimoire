// The stop tool (issue 516; ADR 0016). brigade/stop.ts holds its envelope and its
// words with no engine import. The tool stops a member through the Brigade service,
// by the member and not a job id (brigade-service C24). Its guards and their order run in
// brigade/tool-start-stop.test.ts. The scan here reads the text of every file under brigade/ for a
// removal command (but for ADR 0078's one).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { ENVELOPE } = await import('../brigade/stop.ts');

test('C2: the engine\'s own fields are left out of a tool\'s input', () => {
  assert.ok(ENVELOPE.includes('requestMeta') && ENVELOPE.includes('agentId'));
});

test('C2: brigade/ holds no removal command text, but for the one a failed start takes its worktree back with', () => {
  const dir = new URL('../brigade/', import.meta.url);
  const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter(f => /\.(?:ts|tsx)$/.test(f) && !/\.test\./.test(f) && !f.startsWith('types'));
  assert.ok(files.length > 5);
  const REMOVALS: [string, (text: string) => number][] = [
    ...['worktree remove', 'branch -d', 'branch -D', "'-D'", '--force', 'claude rm', "'rm'", 'read_cleanup', 'brigade done', 'brigade cleaner'].map((words): [string, (text: string) => number] => [words, (text: string) => text.split(words).length - 1]),
    ['worktree, remove', (text: string) => text.match(/'worktree',\s*'remove'/g)?.length ?? 0],
    ['branch, -d', (text: string) => text.match(/'branch',\s*'-[dD]'/g)?.length ?? 0],
    ['update-ref, -d', (text: string) => text.match(/'update-ref',\s*'-d'/g)?.length ?? 0],
  ];
  const found = files.flatMap(f => {
    const text = fs.readFileSync(new URL(f.replace(/\\/g, '/'), dir), 'utf8');
    return REMOVALS.flatMap(([what, count]) => Array(count(text)).fill(`${f.replace(/\\/g, '/')}: ${what}`));
  });
  // ADR 0078: the one removal, of the worktree of a start that failed before any prompt, and of its branch. What it does
  // is tested in brigade/service/acp.test.mts and acp-starts.test.mts (C72 to C74).
  assert.deepEqual(found, ['service/worktree.ts: worktree, remove', 'service/worktree.ts: update-ref, -d']);
});
