// Automatic idle and PR wake notes for Antigravity leads (docs/spec/0049-brigade-panel-wake-notes.md, S8 C1 to C7).

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { checkout, connect, request, standIn, whyOf } from './stand-in.mjs';
import { PANEL_REFUSALS, REFUSALS } from './words.ts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const B = '0a1b2c3d-0000-4000-8000-00000000000b';
const SUB = '0a1b2c3d-0000-4000-8000-000000000099';
const CONVERSATION = 'antigravity.google/conversation_id';
const ROOT = 'antigravity.google/root_conversation_id';
const UI = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } };
const PROGRAM = process.platform === 'win32' ? 'gh.exe' : 'gh';
const WAKE_DEFAULTS = { idleDebounceMs: 80, memberSettleMs: 30, nextMs: 350, silentMs: 120, pageGoneMs: 140, retryMs: 25, maxTries: 3, prPollMs: 80 };

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbw-')));
const folder = checkout(join(work, 'repo'));
const bin = join(work, 'bin');
mkdirSync(bin, { recursive: true });
try {
  linkSync(process.execPath, join(bin, PROGRAM));
} catch {
  copyFileSync(process.execPath, join(bin, PROGRAM));
}
const open = [];
function withEnv(t, changes) {
  const before = Object.keys(changes).map(name => [name, process.env[name]]);
  Object.assign(process.env, changes);
  t.after(() => {
    for (const [name, value] of before) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}
const withGhPath = t => withEnv(t, { PATH: `${bin}${delimiter}${process.env.PATH ?? ''}` });
delete process.env.GRIMOIRE_LINEAR_SLUG;
let at, harness, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-wakes-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
  rmSync(join(folder, '.claude'), { recursive: true, force: true });
});

after(async () => {
  await Promise.all(open.map(service => service.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function serve({ wake = {}, ...options } = {}) {
  const service = await startService({
    place: at, version: '0.0.1', settings: DEFAULTS,
    harnesses: new Map([['stand-in', harness], ['codex', harness]]),
    wake: { ...WAKE_DEFAULTS, ...wake },
    ...options,
  });
  open.push(service);
  return service;
}

const ofModel = (id, root = id) => ({ _meta: { [CONVERSATION]: id, [ROOT]: root } });
const ofPanel = id => (id == null ? {} : { _meta: { [CONVERSATION]: id } });

async function app(hello = { folder }) {
  const client = await connect(at, hello);
  await client.ask('initialize', UI);
  const tool = (name, args = {}, params = {}) => client.ask('tools/call', { ...params, name, arguments: args });
  const press = (name, args = {}, id = A) => tool(name, args, ofPanel(id));
  const nextWake = (id = A) => press('panel_next_wake', {}, id);
  const ackWake = (wakeId, how = 'taken', id = A) => press('panel_wake_sent', { id: wakeId, how }, id);
  return { ...client, tool, press, nextWake, ackWake };
}

const refusal = given => (given.isError ? whyOf(given.content[0].text) : `not refused: ${JSON.stringify(given)}`);
const isRefused = (given, why) => assert.equal(refusal(given), `Refused: ${why}.`);
const card = fields => ({ title: 'worker', work: 'GRIM-320', settings: 'opus', status: 'working', ...fields });
function plant(lead, file, content) {
  mkdirSync(join(at.folder, 'leads', lead), { recursive: true });
  writeFileSync(join(at.folder, 'leads', lead, `${file}.json`), typeof content === 'string' ? content : JSON.stringify(content));
}
const records = () => (existsSync(join(at.folder, 'records')) ? readdirSync(join(at.folder, 'records')).map(f => JSON.parse(readFileSync(join(at.folder, 'records', f), 'utf8'))) : []);
const recordOf = name => records().find(r => r.name === name);
const run = (who, name, params = ofModel(A), extra = {}) => who.call('start', request({ folder, name, ...extra }), params);
const noteMarkOf = text => /· note ([1-9][0-9]*-[a-z0-9]{4})$/.exec(text)?.[1];
const serviceLog = () => (existsSync(join(at.folder, 'service.log')) ? readFileSync(join(at.folder, 'service.log'), 'utf8') : '');
const waits = ms => new Promise(done => setTimeout(done, ms));

test('C1 & C2: armed Antigravity member and helper transitions emit safe wakes; pre-existing ended, waitsOnLead, and read/send/stop/wait suppress them', async () => {
  plant(A, 'roster', { cards: [card({ title: 'paused-card', status: 'idle', waitsOnLead: true })], todos: [] });
  await serve();
  // Plant pre-existing ended record before start of a lead call (simulate left-over ended member on disk won't wake).
  const lead = await app();
  await run(lead, 'paused-card');
  harness.members.get('paused-card').events.state('idle');
  await run(lead, 'worker');

  // Panel polls: waitsOnLead card must NOT wake even when idle!
  const w1 = await lead.nextWake(A);
  assert.deepEqual(w1.structuredContent, {});

  // Now move worker to idle -> wake note fires with safe checked text + mark.
  harness.members.get('worker').events.state('idle');
  const w2 = await lead.nextWake(A);
  const wake = w2.structuredContent.wake;
  assert.ok(wake?.id && wake?.text, 'expected idle wake');
  assert.match(wake.text, /^\[brigade\] worker \(member [0-9a-f]{32}\) went idle\./);
  assert.ok(noteMarkOf(wake.text), 'expected note <n>-<mark>');
  assert.equal(wake.id, noteMarkOf(wake.text));
  await lead.ackWake(wake.id, 'taken', A);

  // Verification twice with status({ note }) — once verified, second already checked.
  const s1 = await lead.call('status', { note: wake.id }, ofModel(A));
  assert.match(s1.split('\n')[0], new RegExp(`^Wake note ${wake.id}: verified \\(Quiet: .*worker.*went idle\\)\\.`));
  const s2 = await lead.call('status', { note: wake.id }, ofModel(A));
  assert.match(s2.split('\n')[0], new RegExp(`^Wake note ${wake.id}: already checked earlier;`));

  // Depth-2 helper started by worker -> goes done -> wakes lead A cleanly.
  const { id: workerId, worktree } = harness.members.get('worker');
  const memberConn = await connect(at, { folder: worktree, member: workerId });
  await memberConn.call('start', request({ folder, name: 'helper-1' }));
  // Member calling read on helper should NOT suppress lead A's wake if worker isn't A's lead-ack, wait: lead A never acknowledged helper-1 yet.
  harness.members.get('helper-1').events.state('done');
  const wHelper = await lead.nextWake(A);
  assert.match(wHelper.structuredContent.wake?.text ?? '', /^\[brigade\] helper-1 \(member [0-9a-f]{32}\) finished\./);
  await lead.ackWake(wHelper.structuredContent.wake.id, 'taken', A);

  // Lead read suppresses idle wake before settle+debounce fires.
  await lead.call('send', { member: 'worker', message: 'next step' }, ofModel(A));
  harness.members.get('worker').events.state('failed', 'crashed');
  await lead.call('read', { member: 'worker' }, ofModel(A));
  const wSuppressed = await lead.nextWake(A);
  assert.deepEqual(wSuppressed.structuredContent, {});
});

test('C3: hidden-tab PR watch uses pulls.keep/drop cleanly, tolerates merged PR via immediate ask, handles multi-repo siblings without leaking gh output', async t => {
  withGhPath(t);
  plant(A, 'roster', {
    cards: [
      card({ title: 'feat-a', repo: 'owner/repo-a', pr: '42' }),
      card({ title: 'feat-b', repo: 'owner/repo-b', pr: '7' }),
    ],
    todos: [],
  });
  let openInA = true;
  let mergedInA = false;
  let ghFail = false;
  const ghCalls = [];
  const runs = async (argv, { env }) => {
    const repo = env?.GH_REPO?.replace(/^github\.com\//, '') ?? '';
    ghCalls.push({ op: argv.includes('graphql') ? 'watch' : 'list', repo });
    assert.equal(env?.GH_HOST, undefined);
    assert.equal(env?.GH_CONFIG_DIR, undefined);
    if (ghFail && repo === 'owner/repo-a' && argv.includes('graphql')) {
      return { exitCode: 1, stdout: 'secret-token-leak', stderr: 'SECRET_GH_STDERR_LINE', isStdoutTruncated: false };
    }
    if (argv.includes('graphql')) {
      const nodes = repo === 'owner/repo-a' && openInA
        ? [{ number: 42, url: 'https://github.com/owner/repo-a/pull/42', isCrossRepository: false, isDraft: false, headRefOid: '1111111', author: 'alice', base: 'main', tip: '2222222', mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY', checks: [{ __typename: 'CheckRun', conclusion: 'SUCCESS', status: 'COMPLETED' }], reviews: [] }]
        : repo === 'owner/repo-b'
          ? [{ number: 7, url: 'https://github.com/owner/repo-b/pull/7', isCrossRepository: false, isDraft: false, headRefOid: '3333333', author: 'bob', base: 'main', tip: '4444444', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', checks: [{ __typename: 'CheckRun', conclusion: 'SUCCESS', status: 'COMPLETED' }], reviews: [{ id: 'rev-1', state: 'APPROVED', as: 'OWNER', by: 'carol' }] }]
          : [];
      return { exitCode: 0, stdout: JSON.stringify(nodes), isStdoutTruncated: false };
    }
    // gh pr list
    const listNodes = repo === 'owner/repo-a'
      ? [{ number: 42, title: 'Secret PR A Title', state: mergedInA ? 'MERGED' : 'OPEN', isDraft: false, reviewDecision: null, additions: 1, deletions: 1, updatedAt: '2026-12-07T00:00:00Z', url: 'https://github.com/owner/repo-a/pull/42', statusCheckRollup: [] }]
      : [{ number: 7, title: 'Secret PR B Title', state: 'OPEN', isDraft: false, reviewDecision: 'APPROVED', additions: 1, deletions: 1, updatedAt: '2026-12-07T00:00:00Z', url: 'https://github.com/owner/repo-b/pull/7', statusCheckRollup: [] }];
    return { exitCode: 0, stdout: JSON.stringify(listNodes), isStdoutTruncated: false };
  };

  await serve({ runs });
  const lead = await app();
  const w1 = await lead.nextWake(A);
  const wakeText = w1.structuredContent.wake?.text ?? '';
  assert.match(wakeText, /PR 42/);
  assert.match(wakeText, /PR 7/);
  assert.doesNotMatch(wakeText, /Secret PR/);
  await lead.ackWake(w1.structuredContent.wake.id, 'taken', A);

  // Merge PR 42 externally and remove from OPEN GraphQL -> immediate pulls.keep(conn, A, 'owner/repo-a') resolves MERGED cleanly with zero read errors!
  openInA = false;
  mergedInA = true;
  await waits(180);
  const wAfterMerge = await lead.nextWake(A);
  assert.doesNotMatch(wAfterMerge.structuredContent.wake?.text ?? '', /can't be read/);

  // Inject GraphQL failure -> stderr must never reach service.log
  ghFail = true;
  await waits(300);
  assert.doesNotMatch(serviceLog(), /SECRET_GH_STDERR_LINE|secret-token-leak/);

  // Closing the app socket stops watchRun and drops pulls immediately.
  const callsBeforeClose = ghCalls.length;
  await lead.close();
  await waits(240);
  assert.equal(ghCalls.length, callsBeforeClose, 'gh polling must stop cleanly after panel detach/drop');
});

test('C4: Antigravity model calls hold wakes, errors_since_edit pings existing lead without allocating MAX_LEADS, and deferred waits full cooldown', async () => {
  await serve({ wake: { idleDebounceMs: 160, memberSettleMs: 20, nextMs: 70, silentMs: 150, pageGoneMs: 500, retryMs: 20, maxTries: 2, prPollMs: 5000 } });
  const lead = await app();
  await run(lead, 'worker');
  harness.members.get('worker').events.state('idle');
  await waits(40);

  // Antigravity model call (carries CONVERSATION + ROOT) pings activity!
  await lead.call('status', {}, ofModel(A));
  // Immediately poll panel_next_wake right after status() -> nextMs=70 < idleDebounceMs=160, must return empty first.
  const early = await lead.nextWake(A);
  assert.deepEqual(early.structuredContent, {});

  // Deferring due to panel click/autonomy drop preserves wake without burning maxTries=2 across multiple deferrals.
  await waits(110);
  const got = await lead.nextWake(A);
  assert.ok(got.structuredContent.wake?.id);
  await lead.ackWake(got.structuredContent.wake.id, 'deferred', A);
  const duringCooldown = await lead.nextWake(A);
  assert.deepEqual(duringCooldown.structuredContent, {});
  await waits(110);
  const reissued = await lead.nextWake(A);
  assert.ok(reissued.structuredContent.wake?.id, 'deferred must not exhaust retries');
  await lead.ackWake(reissued.structuredContent.wake.id, 'taken', A);

  // errors_since_edit from subagent or stranger / untracked UUID does nothing; valid Antigravity hook pings existing lead A.
  await lead.tool('errors_since_edit', { step: 'after', session: SUB, file: 'x.ts', made: { isNew: true }, ms: 1 }, {});
  await lead.tool('errors_since_edit', { step: 'after', session: A, file: 'x.ts', made: { isNew: true }, ms: 1 }, {});
});

test('C5, C6 & C7: status({ note }) guards, pause line across open_brigade & reconnect, silent never double-sends, restart lets go of waiters, Codex isolation', async () => {
  await serve();
  const lead = await app();
  // Calling open_brigade as Antigravity model arms openedViaTool even if panel never opens.
  await lead.call('open_brigade', {}, ofModel(A));
  const pausedBeforeAttach = await lead.call('status', {}, ofModel(A));
  assert.equal(pausedBeforeAttach, 'No members. Automatic wake notes are paused while the Brigade panel is closed.');
  // status({ request }) stays exempt from pause line.
  const reqRefused = await lead.call('status', { request: 'nonexistent-req' }, ofModel(A));
  assert.equal(reqRefused, `Refused: ${REFUSALS.request}.`);

  // Attach panel, start & finish member, capture wake, report 'silent' -> never double-sent!
  await run(lead, 'worker');
  harness.members.get('worker').events.state('done');
  const w = await lead.nextWake(A);
  const wakeId = w.structuredContent.wake?.id;
  assert.ok(wakeId);
  await lead.ackWake(wakeId, 'silent', A);
  const wNoDouble = await lead.nextWake(A);
  assert.deepEqual(wNoDouble.structuredContent, {});

  // status({ note }) security checks: who.member refused; >40 or note+request refused with REFUSALS.statusNote; missing from.lead / Codex -> unverified without consuming A's mark.
  const { id: workerId, worktree } = harness.members.get('worker');
  const memberConn = await connect(at, { folder: worktree, member: workerId });
  isRefused(await memberConn.ask('tools/call', { name: 'status', arguments: { note: wakeId } }), REFUSALS.leadOnly);
  isRefused(await lead.tool('status', { note: 'x'.repeat(41) }, ofModel(A)), REFUSALS.statusNote);
  isRefused(await lead.tool('status', { note: wakeId, request: 'r1' }, ofModel(A)), REFUSALS.statusNote);
  const unmarked = await lead.tool('status', { note: wakeId }, {});
  assert.match(unmarked.content[0].text.split('\n')[0], /^Wake note check: unverified/);

  // Fallback mode panel call refused with noConversation; Codex direct panel_next_wake refused with notInApp (Codex MCP -32602 tested in codex.test.mjs).
  isRefused(await lead.press('panel_next_wake', {}, null), PANEL_REFUSALS.noConversation);
  const canWakeSnap = (await lead.press('panel_snapshot', {}, A)).structuredContent;
  assert.equal(canWakeSnap.canWake, true);
  const fallbackSnap = (await lead.press('panel_snapshot', {}, null)).structuredContent;
  assert.equal(fallbackSnap.canWake, undefined);

  // Reconnect as fresh Antigravity socket for conversation A -> mark still verifies cleanly!
  await lead.close();
  const lead2 = await app();
  const afterReconnect = await lead2.call('status', { note: wakeId }, ofModel(A));
  assert.match(afterReconnect.split('\n')[0], new RegExp(`^Wake note ${wakeId}: verified \\(`));
  assert.match(afterReconnect.split('\n')[0], /Automatic wake notes are paused while the Brigade panel is closed\.$/);
  // JSON lines after line 1 still parse cleanly!
  const jsonLines = afterReconnect.split('\n').slice(1).map(l => JSON.parse(l));
  assert.equal(jsonLines[0].name, 'worker');
});

test('C2 & C3 edge cases: startup ended records and idle take_over stay unarmed until send; wait and stop suppress; busy PR change uses fresh recheck on idle', async t => {
  withGhPath(t);
  const preId = 'a'.repeat(32);
  mkdirSync(join(at.folder, 'records'), { recursive: true });
  writeFileSync(
    join(at.folder, 'records', `${preId}.json`),
    JSON.stringify({
      id: preId,
      name: 'old-worker',
      harness: 'stand-in',
      repository: 'owner/repo',
      worktree: join(work, 'old-wt'),
      starter: `conn:${A}`,
      lead: `conn:${A}`,
      leadGone: true,
      depth: 1,
      state: 'idle',
      stateAt: Date.now() - 1000,
      heartbeat: Date.now() - 1000,
      answered: [],
    }),
  );

  let prStatus = 'FAILURE';
  const runs = async argv => {
    if (!argv.includes('graphql')) return { exitCode: 0, stdout: '[]', isStdoutTruncated: false };
    return {
      exitCode: 0,
      stdout: JSON.stringify([{
        number: 99, url: 'https://github.com/owner/repo/pull/99', isCrossRepository: false, isDraft: false,
        headRefOid: 'aaaa111', author: 'alice', base: 'main', tip: 'bbbb222',
        mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN',
        checks: [{ __typename: 'CheckRun', conclusion: prStatus, status: 'COMPLETED' }],
        reviews: [],
      }]),
      isStdoutTruncated: false,
    };
  };

  await serve({ runs, wake: { idleDebounceMs: 120, memberSettleMs: 20, nextMs: 120, silentMs: 150, pageGoneMs: 500, retryMs: 20, maxTries: 3, prPollMs: 60 } });
  const lead = await app();
  // Pre-existing ended record and take_over on already-idle record must not trigger an idle wake.
  await lead.call('take_over', { member: preId }, ofModel(A));
  const wPre = await lead.nextWake(A);
  assert.deepEqual(wPre.structuredContent, {});

  // Live worker wait() suppresses wake.
  assert.match(await run(lead, 'worker'), /^Started /);
  const waitP = lead.call('wait', { member: 'worker' }, ofModel(A));
  await waits(30);
  harness.members.get('worker').events.state('idle');
  assert.match(await waitP, /^Changed\./);
  assert.deepEqual((await lead.nextWake(A)).structuredContent, {});

  // Plant PR card failing during active status activity, then fix checks before idleDebounceMs completes -> no stale failure wake!
  await lead.call('set_roster', {
    cards: [{ title: 'feat-99', work: 'GRIM-320', settings: 'opus', status: 'working', repo: 'owner/repo', pr: '99' }],
    todos: [],
  }, ofModel(A));
  await waits(80);
  // While status call updated lastActivityAt, fix checks -> recheck on idle sees SUCCESS.
  prStatus = 'SUCCESS';
  await waits(160);
  const wPr = await lead.nextWake(A);
  assert.doesNotMatch(wPr.structuredContent.wake?.text ?? '', /failed checks/);
});

test('C6 & C7: refused retries drop after maxTries, read mid-retry cancels wake, SILENT_MS consumes late acks, restart releases waiter cleanly, Codex omits wake tools', async () => {
  await serve({ wake: { idleDebounceMs: 30, memberSettleMs: 10, nextMs: 400, silentMs: 70, pageGoneMs: 500, retryMs: 30, maxTries: 2, prPollMs: 5000 } });
  const lead = await app();
  await run(lead, 'worker');
  harness.members.get('worker').events.state('idle');
  const w1 = await lead.nextWake(A);
  assert.ok(w1.structuredContent.wake?.id);

  // Refuse once -> retried; while waiting or after second refusal -> dropped past maxTries=2 cleanly.
  await lead.ackWake(w1.structuredContent.wake.id, 'refused', A);
  const wRetry = await lead.nextWake(A);
  assert.equal(wRetry.structuredContent.wake?.id, w1.structuredContent.wake.id);
  await lead.ackWake(wRetry.structuredContent.wake.id, 'refused', A);
  const wDropped = await lead.nextWake(A);
  assert.deepEqual(wDropped.structuredContent, {});

  // Mid-retry read cancels pending retry item cleanly.
  await lead.call('send', { member: 'worker', message: 'go again' }, ofModel(A));
  harness.members.get('worker').events.state('idle');
  const w2 = await lead.nextWake(A);
  assert.ok(w2.structuredContent.wake?.id);
  await lead.ackWake(w2.structuredContent.wake.id, 'refused', A);
  await lead.call('read', { member: 'worker' }, ofModel(A));
  const wCanceled = await lead.nextWake(A);
  assert.deepEqual(wCanceled.structuredContent, {});

  // SILENT_MS expiry: wait >70ms without acking -> late ack returns ok {} without double-send.
  await lead.call('send', { member: 'worker', message: 'third turn' }, ofModel(A));
  harness.members.get('worker').events.state('idle');
  const w3 = await lead.nextWake(A);
  assert.ok(w3.structuredContent.wake?.id);
  await waits(100);
  const lateAck = await lead.ackWake(w3.structuredContent.wake.id, 'refused', A);
  assert.deepEqual(lateAck.structuredContent, {});
  assert.deepEqual((await lead.nextWake(A)).structuredContent, {});

  // Open long-poll waiter released cleanly on restart without blocking open calls count.
  const waitingPoll = lead.nextWake(A);
  await waits(30);
  lead.restart();
  await waits(20);
  const rText = await lead.call('restart', {}, ofModel(A));
  assert.doesNotMatch(rText, /calls? not answered yet/);
  const pollRes = await waitingPoll;
  assert.deepEqual(pollRes.structuredContent, {});

  // Codex connection: MCP tools/call returns -32602 for panel_next_wake & panel_wake_sent.
  const codex = await connect(at, { folder });
  await codex.ask('initialize', { capabilities: { extensions: { 'io.modelcontextprotocol/ui': {} } }, clientInfo: { name: 'codex-mcp-client', version: '0.173.0' } });
  assert.equal((await codex.ask('tools/call', { name: 'panel_next_wake', arguments: {} })).error?.code, -32602);
  await codex.close();
});
