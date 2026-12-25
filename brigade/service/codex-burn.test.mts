import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { checkout, standIn } from './stand-in.mts';
import { until } from './wait.mts';

const now = Date.parse('2026-01-01T23:59:30Z');
const timestamp = new Date(now - 120_000).toISOString();
const lines = (rows: object[]) => rows.map((row: any) => JSON.stringify(row) + '\n').join('');
const usage = (input: number) => ({ input_tokens: input, cached_input_tokens: 20, output_tokens: 3 });
const call = (id: string, input: number, ordinal = 8) => ({
  type: 'token_usage_record', timestamp, ordinal, payload: { response_id: id, usage: usage(input) },
});
const count = (input: number) => ({
  type: 'event_msg', timestamp, payload: { type: 'token_count', info: { total_token_usage: usage(input) } },
});

test('C10: Codex replaces turn estimates with calls across midnight, including nested forks only once', async t => {
  t.mock.timers.enable({ apis: ['Date'], now });
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'grim-rollout-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = join(home, 'custom');
  t.after(() => {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
  });
  function rollout(day: string, payload: { id: string; [more: string]: unknown }, ...rows: object[]) {
    const dir = join(process.env.CODEX_HOME!, 'sessions', day);
    mkdirSync(dir, { recursive: true });
    const path = join(dir, 'rollout-' + payload.id + '.jsonl');
    writeFileSync(path, lines([{ type: 'session_meta', payload }, ...rows]));
    utimesSync(path, now / 1000, now / 1000);
    return path;
  }
  const fake = standIn();
  const members = openMembers({ folder: home, home, version: '0.0.0', settings: DEFAULTS,
    harnesses: new Map([['codex', fake]]), changed: () => {} });
  t.after(() => members.close());
  const lead = members.caller({ version: '0.0.0', folder: home });
  const started = await members.call('start', lead, { harness: 'codex', name: 'worker', repository: 'owner/repo',
    folder: checkout(join(home, 'repo')), model: 'gpt-test', effort: 'medium' }, new AbortController().signal);
  assert.ok('text' in started, JSON.stringify(started));
  const { id, events } = fake.members.get('worker')!;
  events.context(42, 100);
  events.burned(900);
  assert.equal(members.figures(id)!.burnSource, 'turn');

  const today = '2026/01/01';
  // The root started at 2025-12-29 01:30 UTC, still the 28th west of UTC.
  const root = '019b67b9-f9c0-7000-8000-000000000001';
  rollout('2025/12/28', { id: root }, call('main', 30), count(300));
  const child = rollout(today, { id: 'child', session_id: root, subagent_history_start_ordinal: 8 },
    call('copied', 800, 7), call('first', 40), call('first', 40));
  rollout(today, { id: 'legacy', parent_thread_id: 'child' }, count(50), count(50), count(55));
  rollout(today, { id: 'deep', forked_from_id: 'legacy' }, call('deep', 10));
  // A new thread east of UTC already has tomorrow's local date.
  rollout('2026/01/02', { id: 'east', session_id: root },
    { ...call('east', 50), timestamp: new Date(now - 60_000).toISOString() });
  rollout(today, { id: 'other', session_id: 'elsewhere', parent_thread_id: root }, call('foreign', 900));
  const stale = rollout(today, { id: 'old', session_id: root }, call('old', 700));
  utimesSync(stale, 1, 1);
  events.session(root);
  events.state('idle');
  await until(() => members.figures(id)?.burnSource === 'rollout', 'Codex rollout replaces turn burn');
  const figures = members.figures(id);
  assert.deepEqual(figures!.context, { used: 42, full: 100 });
  assert.deepEqual(figures!.burn!.columns.slice(-3), [13 + 23 + 33 + 5 + 3, 33, 0]);
  events.burned(1000);
  appendFileSync(child, lines([call('first', 40), { ...call('second', 60), timestamp: new Date(now).toISOString() }]));
  events.refreshBurn!();
  await until(() => members.figures(id)!.burn!.columns[29] === 43, 'new call after idle');
  assert.equal(members.figures(id)!.burn!.columns.reduce((a, b) => a + b), 153);
});
