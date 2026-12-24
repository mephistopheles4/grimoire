// The mirari skill's Codex setting (docs/spec/mirari/04-claims.md C1). The check
// refuses any other text in the file, and passes when the file is gone, so this
// test holds that it is there.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('mirari C1: the skill carries the setting that stops Codex starting it on its own', () => {
  const text = readFileSync(new URL('../skills/mirari/agents/openai.yaml', import.meta.url), 'utf8');
  assert.equal(text.replaceAll('\r\n', '\n'), 'policy:\n  allow_implicit_invocation: false\n');
});
