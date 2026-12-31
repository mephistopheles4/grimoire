// Tests of scripts/make-lead-check.mts: where there is a Claude Code, as in athanor's image, its facts hold with no sign-in and
// nothing left behind (GRIM-859). What it shares with the page check, such as an early end, is held in claude-page-check.test.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasClaude, NO_SIGN_IN, noPackages, run } from './real-claude-kit.mts';

const SCRIPT = 'make-lead-check.mts';

// CI has no Claude Code, so there only this test loads the script.
test('with no Claude Code on the machine it says "skipped" with the reason, and passes', t => {
  const { status, stdout } = run(t, SCRIPT, [], { PATH: '', Path: '' });
  assert.equal(status, 0);
  assert.match(stdout, /^skipped: no Claude Code answers on this machine.* \(.+\)$/m);
});

test('its facts hold, with no sign-in, and it leaves the home and the temporary folder as they were', { skip: (!hasClaude && 'there is no Claude Code here') || noPackages }, t => {
  const { status, stdout, stderr, left } = run(t, SCRIPT, [], NO_SIGN_IN);
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /^([1-9]\d*) of \1 facts hold on Claude Code /m);
  assert.deepEqual(left, []);
});
