// Tests of scripts/claude-page-check.mts: it says so where there is no Claude Code, refuses what it does not know,
// and where there is one, as in athanor's image, its facts hold with no sign-in and nothing left behind (GRIM-719).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { shortTmp } from '../brigade/service/wait.mts';

const script = join(import.meta.dirname, '..', 'scripts', 'claude-page-check.mts');
const hasClaude = spawnSync('claude', ['--version'], { timeout: 60_000, windowsHide: true }).status === 0;

/** A run with a home and a temporary folder of its own. */
function run(t: TestContext, args: string[], env: NodeJS.ProcessEnv = {}) {
  const folder = mkdtempSync(join(shortTmp(), 'gpt-'));
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const [home, temp] = [join(folder, 'h'), join(folder, 't')];
  mkdirSync(home);
  mkdirSync(temp);
  const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, TEMP: temp, TMP: temp, TMPDIR: temp, ...env },
    timeout: 240_000,
  });
  return { status, stdout, stderr, left: [...readdirSync(home), ...readdirSync(temp)] };
}

test('with no Claude Code on the machine it says "skipped" with the reason, and passes', t => {
  const { status, stdout } = run(t, [], { PATH: '', Path: '' });
  assert.equal(status, 0);
  assert.match(stdout, /^skipped: no Claude Code answers on this machine \(.+\)$/m);
});

test('an argument it does not know is refused with a next step', t => {
  const { status, stderr } = run(t, ['--with-model']);
  assert.equal(status, 2);
  assert.match(stderr, /^Refused: .+\nNEXT: .+/);
});

test('its facts hold, with no sign-in, and it leaves the home and the temporary folder as they were', { skip: !hasClaude && 'there is no Claude Code here' }, t => {
  const { status, stdout, stderr, left } = run(t, [], { ANTHROPIC_API_KEY: '', CLAUDE_CODE_OAUTH_TOKEN: '' });
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /^(\d+) of \1 facts hold on Claude Code /m);
  assert.deepEqual(left, []);
});
