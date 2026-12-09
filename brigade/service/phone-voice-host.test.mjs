// The phone room's rules as the voice server of Codex or Antigravity holds them
// (docs/spec/0053-voice-page-the-same-in-every-app.md, claim 7): the Private-network check, the caps per address, the
// join code's tries and the rest of 0034 S7 run again, by the same tests, over phone access with its switch in memory
// alone and the voice server's refusal, as brigade/voice/room.ts opens it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

/** The tests of phone.test.mjs about one room's network and its checks; not those of the service's own switch or mod. */
const RULES = '^(claim [14589]|S5\\.5|S6\\.1|S6\\.4|S7\\.5): ';

test('0053 claim 7: the phone room\'s checks pass as the voice server holds them, by the same tests run in the service', () => {
  // A test run inside a test run reports to its parent unless this is cleared, and then prints nothing.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', `--test-name-pattern=${RULES}`, join(import.meta.dirname, 'phone.test.mjs')], {
    env: { ...env, GRIMOIRE_PHONE_HOST: 'voice' },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 240_000,
  });
  assert.equal(run.error, undefined, String(run.error));
  const passed = run.stdout.split('\n').filter(line => /^ok \d+ - /.test(line) && !/# SKIP/.test(line)).length;
  const failed = run.stdout.split('\n').filter(line => /^not ok/.test(line));
  assert.deepEqual(failed, []);
  // Enough of them ran that a pattern gone stale cannot pass empty.
  assert.ok(passed >= 25, `only ${passed} ran`);
  assert.equal(run.status, 0);
});
