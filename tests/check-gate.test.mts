// The gate job of .github/workflows/check.yml (GRIM-331, GRIM-407): its script,
// run as CI runs it, with each job's result as the environment GitHub gives it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HANG_MS } from '../brigade/service/wait.mts';

const workflow = readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', 'check.yml'), 'utf8').split(/\r?\n/);
const step = workflow.findIndex(line => line.trim() === '- name: Each job that should have run passed');
const from = workflow.findIndex((line, at) => at > step && line.trim() === 'run: |');
const indent = /^ */.exec(workflow[from + 1])![0];
const script = workflow.slice(from + 1, workflow.findIndex((line, at) => at > from && line.trim() !== '' && !line.startsWith(indent))).map(line => line.slice(indent.length)).join('\n');
const bash = spawnSync('bash', ['--version'], { timeout: HANG_MS }).status === 0;

const passed = { LINUX: 'success', LINUX_MOD: 'success', NODE24: 'skipped', NPM_AUDIT: 'success', MACOS: 'skipped', WINDOWS_SERVICE: 'skipped', WINDOWS_MOD: 'skipped', TERMINAL_WINDOW: 'skipped' };
const gate = (env: Record<string, string>) => spawnSync('bash', ['-c', script], { env: { PATH: process.env.PATH, FULL: 'false', RUN_CANCELLED: 'false', ...passed, ...env }, encoding: 'utf8', timeout: HANG_MS }).status;

test('GRIM-407: a fast run a newer run cancelled passes its gate on cancelled jobs, and still fails on a failed one', { skip: !bash && 'no bash' }, () => {
  assert.ok(script.includes('for pair in'), 'the gate script was found');
  assert.equal(gate({}), 0, 'a fast run that passed');
  assert.equal(gate({ RUN_CANCELLED: 'true', LINUX: 'cancelled', LINUX_MOD: 'cancelled' }), 0, 'superseded');
  assert.equal(gate({ RUN_CANCELLED: 'true', LINUX: 'failure', LINUX_MOD: 'cancelled' }), 1, 'a job failed before the cancel');
  assert.equal(gate({ NPM_AUDIT: 'failure' }), 1, 'GRIM-522: the audit job failed');
  assert.equal(gate({ LINUX: 'cancelled' }), 1, 'a job cancelled in a run that was not, as by its time limit');
  assert.equal(gate({ RUN_CANCELLED: 'true', LINUX: 'skipped' }), 1, 'a fast-tier job skipped in a cancelled run');
  assert.equal(gate({ RUN_CANCELLED: 'true', MACOS: 'failure' }), 1, 'a full-tier job that ran and failed in the fast tier');
  const full = { FULL: 'true', NODE24: 'success', MACOS: 'success', WINDOWS_SERVICE: 'success', WINDOWS_MOD: 'success', TERMINAL_WINDOW: 'success' };
  assert.equal(gate(full), 0, 'a full run that passed');
  assert.equal(gate({ ...full, NODE24: 'skipped' }), 1, 'GRIM-373: Node 24 skipped on a ready pull request or on main');
  assert.equal(gate({ ...full, TERMINAL_WINDOW: 'failure' }), 1, 'no real terminal window passed');
  assert.equal(gate({ ...full, RUN_CANCELLED: 'true', LINUX: 'cancelled' }), 1, 'the full tier fails closed on a cancel');
});
