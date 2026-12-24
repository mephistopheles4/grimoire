// Tests of scripts/record-brigade-stats.mjs: a fixture that cannot be created
// fails the run and still removes the run's scratch folder (issue 282), and a
// new Claude Code version alone is no difference (GRIM-611).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RECORDED } from '../brigade/recorded-stats.ts';
import { compareRecordings } from '../scripts/lib/recording.mjs';

const script = join(fileURLToPath(import.meta.url), '..', '..', 'scripts', 'record-brigade-stats.mjs');

test('a failed fixture exits non-zero and leaves no scratch folder', { skip: process.platform !== 'win32' && 'the recorder runs on Windows only' }, () => {
  const temp = mkdtempSync(join(tmpdir(), 'record-stats-test-'));
  try {
    const run = spawnSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...process.env, TEMP: temp, TMP: temp, BRIGADE_STATS_BREAK_FIXTURE: 'junction' },
      timeout: 90_000,
    });
    assert.notEqual(run.status, 0, run.stdout + run.stderr);
    assert.match(run.stderr, /could not create the junction fixture/);
    assert.deepEqual(readdirSync(temp), []);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('a recording with the same answers from another Claude Code version matches, and one with another answer does not', () => {
  const kept = readFileSync(join(script, '..', '..', 'brigade', 'recorded-stats.ts'), 'utf8');
  const { engine } = RECORDED;
  const newer = kept.replace(`engine: "${engine}"`, 'engine: "9.9.9"');
  assert.notEqual(newer, kept);
  assert.deepEqual(compareRecordings(kept, newer), { isSame: true, recordedOn: engine, answeredBy: '9.9.9' });
  assert.equal(compareRecordings(kept.replace(/\r?\n/g, '\r\n'), newer).isSame, true);
  assert.equal(compareRecordings(kept, newer.replace('isLink: true', 'isLink: false')).isSame, false);
  assert.equal(compareRecordings('', newer).isSame, false);
});
