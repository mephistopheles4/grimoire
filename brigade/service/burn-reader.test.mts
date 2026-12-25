// Tests for the shared async incremental JSONL burn reader and timestamped burn
// bucket / source-transition rules (GRIM-578 C1-C3).

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, realpathSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { burnEnd } from '../view.ts';
import {
  createAntigravityState,
  createBurnReader,
  MAX_CHUNK_BYTES,
  parseAntigravityLine,
  readIncremental,
type AntigravityState,
} from './burn-reader.ts';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { checkout, standIn } from './stand-in.mts';
import { until } from './wait.mts';

const makeTmp = (t: TestContext) => {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'grim-burn-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

const stepLine = (stepIndex: number, createdAt: string, inputTokens: number, outputTokens: number, extra: { note?: string; status?: string } = {}) =>
  `${JSON.stringify({
    type: 'PLANNER_RESPONSE',
    status: 'DONE',
    step_index: stepIndex,
    created_at: createdAt,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    ...extra,
  })}\n`;

test('C3: readIncremental reads appended bytes, skips malformed lines, ignores missing/dirs, and resets on truncation', async t => {
  const dir = makeTmp(t);
  const file = join(dir, 'transcript.jsonl');
  const cursor = { offset: 0, remainder: Buffer.alloc(0), state: createAntigravityState() };

  // Missing file and directory both return [] cleanly.
  assert.deepEqual(await readIncremental(file, cursor, parseAntigravityLine, createAntigravityState), []);
  assert.deepEqual(await readIncremental(dir, cursor, parseAntigravityLine, createAntigravityState), []);

  const t1 = '2026-12-22T01:00:10.000Z';
  const t2 = '2026-12-22T01:01:20.000Z';
  const ignored = [
    'not-json\n',
    'null\r\n',
    `${JSON.stringify({ type: 'USER_INPUT', status: 'DONE', step_index: 9, created_at: t1, input_tokens: 50, output_tokens: 10 })}\n`,
    stepLine(8, t1, 50, 10, { status: 'RUNNING' }),
    stepLine(7, t1, 0, 0),
    stepLine(6, 'not-a-date', 50, 10),
  ].join('');
  writeFileSync(file, `${ignored}${stepLine(0, t1, 100, 25)}${stepLine(0, t1, 100, 25)}`);
  const first = await readIncremental(file, cursor, parseAntigravityLine, createAntigravityState);
  assert.deepEqual(first, [{ tokens: 125, at: Date.parse(t1) }]);

  // No new bytes -> empty.
  assert.deepEqual(await readIncremental(file, cursor, parseAntigravityLine, createAntigravityState), []);

  // Partial line buffered across appends.
  const line2 = stepLine(1, t2, 200, 50);
  appendFileSync(file, line2.slice(0, 20));
  assert.deepEqual(await readIncremental(file, cursor, parseAntigravityLine, createAntigravityState), []);
  appendFileSync(file, line2.slice(20));
  const second = await readIncremental(file, cursor, parseAntigravityLine, createAntigravityState);
  assert.deepEqual(second, [{ tokens: 250, at: Date.parse(t2) }]);

  // Truncation resets offset and dedupe state so step 0 is read again.
  truncateSync(file, 0);
  writeFileSync(file, stepLine(0, t2, 300, 10));
  const third = await readIncremental(file, cursor, parseAntigravityLine, createAntigravityState);
  assert.deepEqual(third, [{ tokens: 310, at: Date.parse(t2) }]);
});

test('C3: readIncremental reads past 4 MiB in one pass and preserves multi-byte UTF-8 split across chunks', async t => {
  const dir = makeTmp(t);
  const file = join(dir, 'large.jsonl');
  const t1 = '2026-12-22T01:00:10.000Z';
  const t2 = '2026-12-22T01:01:10.000Z';

  // Place a 4-byte emoji (U+1F680) right across the 4 MiB chunk boundary.
  const emoji = '🚀';
  const prefixObj = '{"type":"NOTE","text":"';
  const suffixObj = '"}\n';
  const padLen = MAX_CHUNK_BYTES - Buffer.byteLength(prefixObj) - 2;
  const line1 = `${prefixObj}${'a'.repeat(padLen)}${emoji}${suffixObj}`;
  const line2 = stepLine(1, t1, 400, 50, { note: emoji });
  const line3 = stepLine(2, t2, 500, 60, { note: 'café' });

  const seenNotes: unknown[] = [];
  const cursor = { offset: 0, remainder: Buffer.alloc(0), state: createAntigravityState() };
  const parseWithNote = (line: Record<string, unknown>, state: AntigravityState) => {
    if (line.type === 'NOTE') seenNotes.push(line.text);
    if (typeof line.note === 'string') seenNotes.push(line.note);
    return parseAntigravityLine(line, state);
  };

  writeFileSync(file, line1 + line2 + line3, 'utf8');
  const entries = await readIncremental(file, cursor, parseWithNote, createAntigravityState);
  assert.equal(entries.length, 2, 'reads across chunk boundary to EOF in one pass');
  assert.deepEqual(entries, [
    { tokens: 450, at: Date.parse(t1) },
    { tokens: 560, at: Date.parse(t2) },
  ]);
  assert.ok((seenNotes[0] as string).endsWith(emoji), 'multi-byte UTF-8 character across 4 MiB boundary stays intact');
  assert.equal(seenNotes[1], emoji);
  assert.equal(seenNotes[2], 'café');
});

test('C3: createBurnReader throttles normal pokes, runs force immediately, caps files, and coalesces in-flight force', async t => {
  const dir = makeTmp(t);
  const mainFile = join(dir, 'main.jsonl');
  const subFile = join(dir, 'sub.jsonl');
  const extraFile = join(dir, 'extra.jsonl');
  const t1 = '2026-12-22T01:00:10.000Z';
  const t2 = '2026-12-22T01:01:10.000Z';
  writeFileSync(mainFile, stepLine(0, t1, 100, 20));
  writeFileSync(subFile, '');
  writeFileSync(extraFile, stepLine(0, t2, 999, 1));

  let clock = Date.parse('2026-12-22T01:02:00.000Z');
  const seen: any[] = [];
  const reader = createBurnReader({
    parseLine: parseAntigravityLine,
    createState: createAntigravityState,
    onEntries: (memberId, entries) => seen.push({ memberId, entries }),
    throttleMs: 10_000,
    now: () => clock,
    maxFiles: 2,
  });

  reader.register('m1', mainFile);
  reader.register('m1', subFile);
  reader.register('m1', extraFile); // over maxFiles: 2 -> ignored
  reader.register('m1', mainFile); // duplicate register -> keeps cursor
  reader.poke('m1');
  await reader.wait('m1');
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].entries, [{ tokens: 120, at: Date.parse(t1) }]);

  // Append to subagent file within throttle window: normal poke skips, force reads.
  appendFileSync(subFile, stepLine(0, t2, 300, 40));
  clock += 5_000;
  reader.poke('m1');
  await reader.wait('m1');
  assert.equal(seen.length, 1, 'normal poke within throttle window does not re-read');

  reader.poke('m1', { force: true });
  await reader.wait('m1');
  assert.equal(seen.length, 2, 'force poke reads immediately (and extraFile was capped out)');
  assert.deepEqual(seen[1].entries, [{ tokens: 340, at: Date.parse(t2) }]);

  // Forced poke while a read is in flight queues one trailing pass.
  const slow: unknown[] = [];
  let seenFirst = false;
  const coalesced = createBurnReader({
    parseLine: parseAntigravityLine,
    createState: createAntigravityState,
    onEntries: (_memberId, entries) => {
      slow.push(entries);
      if (!seenFirst) {
        seenFirst = true;
        appendFileSync(subFile, stepLine(1, t2, 10, 5));
        coalesced.poke('m1', { force: true });
      }
    },
    throttleMs: 10_000,
    now: () => clock,
  });
  coalesced.register('m1', subFile);
  coalesced.poke('m1');
  await coalesced.wait('m1');
  assert.equal(slow.length, 2, 'trailing forced pass runs after in-flight pass completes');
  assert.deepEqual(slow[1], [{ tokens: 15, at: Date.parse(t2) }]);

  // Drop clears tracked files.
  reader.drop('m1');
  assert.equal(reader.hasFiles('m1'), false);
});

test('C1 & C2: timestamped burn buckets clamp clock skew, expose burnSource, and resetBurnFor drops turn-end buckets', async t => {
  const now = Date.parse('2026-12-22T01:10:30.000Z');
  t.mock.timers.enable({ apis: ['Date'], now });

  const dir = makeTmp(t);
  const fake = standIn();
  const members = openMembers({
    folder: dir,
    version: '0.0.0',
    settings: DEFAULTS,
    harnesses: new Map([['fake', fake]]),
    changed: () => {},
  });
  t.after(() => members.close());

  const lead = members.caller({ version: '0.0.0', folder: dir });
  const repoDir = checkout(join(dir, 'repo'));
  const started = await members.call('start', lead, { harness: 'fake', name: 'worker', repository: 'owner/repo', folder: repoDir, model: 'gpt-test', effort: 'medium' }, new AbortController().signal);
  assert.ok('text' in started, JSON.stringify(started));
  const member = fake.members.get('worker');
  assert.ok(member);

  // Turn-end fallback burn.
  member.events.burned(999, undefined, 'turn');
  let fig = members.figures(member.id);
  assert.equal(fig?.burnSource, 'turn');
  assert.equal(fig?.burn?.columns[29], 999);

  // Skewed timestamp 60s ahead of now clamps into bucket 29 without growing burn.at.
  const fiveMinAgo = now - 5 * 60_000;
  member.events.burned(100, now + 60_000, 'turn');
  member.events.burned(200, now + 5 * 60_000, 'turn'); // > 2m ahead -> ignored
  member.events.burned(300, now - 35 * 60_000, 'turn'); // outside 30m -> ignored
  member.events.burned(-5, now, 'turn'); // non-positive -> ignored
  fig = members.figures(member.id);
  assert.equal(fig?.burn?.at, burnEnd(now));
  assert.equal(fig?.burn?.columns.length, 30);
  assert.equal(fig?.burn?.columns[29], 1099);
  assert.ok(fig?.burn?.columns.every(n => Number.isFinite(n)));

  // registerBurnPath validation: rejects stranger, missing member, empty path, and mismatched session.
  const stranger = members.caller({ version: '0.0.0', folder: dir, member: 'does-not-exist' });
  const transcript = join(dir, 'transcript.jsonl');
  writeFileSync(transcript, stepLine(0, new Date(fiveMinAgo).toISOString(), 400, 50));
  const hookCaller = members.caller({ version: '0.0.0', folder: dir, member: member.id });
  assert.equal(members.registerBurnPath(stranger, { transcriptPath: transcript }), false);
  assert.equal(members.registerBurnPath(hookCaller, { transcriptPath: '' }), false);
  member.events.session('session-root');
  assert.equal(members.registerBurnPath(hookCaller, { rootConversationId: 'other-root', transcriptPath: transcript }), false);
  assert.equal(members.registerBurnPath(hookCaller, { rootConversationId: 'session-root', conversationId: 'sub-1', transcriptPath: transcript }), true);
  await until(() => members.figures(member.id)?.burnSource === 'hook', 'hook burn is ingested');

  fig = members.figures(member.id);
  assert.equal(fig?.burnSource, 'hook');
  assert.equal(fig?.burn?.columns.reduce((a, b) => a + b, 0), 450, 'prior turn-end bucket is dropped on transition');
  assert.equal(fig?.burn?.columns[24], 450, 'step lands in its exact 5-minutes-ago bucket');

  // Subsequent turn-end burn is ignored once source is 'hook'.
  member.events.burned(777, now, 'turn');
  assert.equal(members.figures(member.id)?.burn?.columns.reduce((a, b) => a + b, 0), 450);

  // Even after going idle, a newly registered subagent transcript is read immediately (force poke).
  member.events.state('idle');
  const sub = join(dir, 'subagent.jsonl');
  writeFileSync(sub, stepLine(0, new Date(now).toISOString(), 120, 30));
  assert.equal(members.registerBurnPath(hookCaller, { rootConversationId: 'session-root', conversationId: 'sub-2', transcriptPath: sub }), true);
  await until(() => members.figures(member.id)?.burn?.columns.reduce((a, b) => a + b, 0) === 600, 'subagent burn read after idle');

  // Ended member rejects new registrations.
  member.events.state('done');
  assert.equal(members.registerBurnPath(hookCaller, { transcriptPath: sub }), false);
});
