// The gate job of .github/workflows/check.yml (GRIM-331, GRIM-731): its script,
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

const FAST = ['LINUX', 'LINUX_MOD'];
const JOBS = [...FAST, 'NODE24', 'MACOS', 'WINDOWS_SERVICE', 'WINDOWS_MOD'];
/** The gate's exit code when each job ended as its tier needs, but for `changed`. */
const gate = (tier: 'fast' | 'full', changed: Record<string, string> = {}) => {
  const due = Object.fromEntries(JOBS.map(job => [job, tier === 'full' || FAST.includes(job) ? 'success' : 'skipped']));
  return spawnSync('bash', ['-c', script], { env: { PATH: process.env.PATH, FULL: String(tier === 'full'), ...due, ...changed }, encoding: 'utf8', timeout: HANG_MS }).status;
};

test('the gate passes when each job ended as its tier needs, and fails when any one job did not', { skip: !bash && 'no bash' }, () => {
  assert.ok(script.includes('for pair in'), 'the gate script was found');
  for (const tier of ['fast', 'full'] as const) {
    assert.equal(gate(tier), 0, `a ${tier} run that passed`);
    for (const job of JOBS) {
      const wrong = tier === 'full' || FAST.includes(job) ? 'skipped' : 'success';
      for (const result of ['failure', 'cancelled', wrong]) assert.equal(gate(tier, { [job]: result }), 1, `${tier}: ${job} is ${result}`);
    }
  }
});
