// Tests of scripts/claude-page-check.mts: it says so where there is no Claude Code, refuses what it does not know,
// and where there is one, as in athanor's image, its facts hold with no sign-in and nothing left behind (GRIM-719).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { shortTmp } from '../brigade/service/wait.mts';
import { hasClaude, NO_SIGN_IN, noPackages, packages, run } from './real-claude-kit.mts';

const SCRIPT = 'claude-page-check.mts';

test('with no Claude Code on the machine it says "skipped" with the reason, and passes', t => {
  const { status, stdout } = run(t, SCRIPT, [], { PATH: '', Path: '' });
  assert.equal(status, 0);
  assert.match(stdout, /^skipped: no Claude Code answers on this machine.* \(.+\)$/m);
});

test('an argument it does not know is refused with a next step', t => {
  const { status, stderr } = run(t, SCRIPT, ['--with-model']);
  assert.equal(status, 2);
  assert.match(stderr, /^Refused: .+\nNEXT: .+/m);
});

test('its facts hold, with no sign-in, and it leaves the home and the temporary folder as they were', { skip: (!hasClaude && 'there is no Claude Code here') || noPackages }, t => {
  const { status, stdout, stderr, left } = run(t, SCRIPT, [], NO_SIGN_IN);
  assert.equal(status, 0, stdout + stderr);
  assert.match(stdout, /^([1-9]\d*) of \1 facts hold on Claude Code /m);
  assert.deepEqual(left, []);
});

// Windows starts only a real program by its bare name, so a script can't stand in for one there.
test('when Claude Code ends early it fails, and leaves no folder and no process', { skip: (process.platform === 'win32' && 'needs a script as claude') || noPackages }, t => {
  const bin = mkdtempSync(join(shortTmp(), 'gpb-'));
  t.after(() => rmSync(bin, { recursive: true, force: true }));
  writeFileSync(join(bin, 'claude'), '#!/bin/sh\n[ "$1" = --version ] && echo 0.0.0 && exit 0\nexit 3\n', { mode: 0o755 });
  const { status, stderr, left } = run(t, SCRIPT, [], { PATH: bin, GRIMOIRE_DEPS_DIR: packages });
  assert.equal(status, 1);
  assert.match(stderr, /Claude Code ended \(exit 3\)/);
  assert.deepEqual(left, []);
});
