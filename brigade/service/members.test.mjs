// The Brigade service's members and steering tools (docs/spec/0017-brigade-service.md,
// S3.5 to S3.11), driven through the service's pipe against a harness that is a
// stand-in. The claim numbers are the spec's S10.

import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { checkout, connect, request, standIn } from './stand-in.mjs';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SECRET = 'sk-ant-planted-0123456789';
const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbm-')));
const folder = checkout(join(work, 'repo'));
const open = [];
let at, harness, harnesses, count = 0;

beforeEach(() => {
  const data = join(work, `data-${count++}`);
  at = { folder: data, address: process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-brigade-members-${process.pid}-${count}` : join(data, 's') };
  harness = standIn();
  harnesses = new Map([['stand-in', harness]]);
  rmSync(join(folder, '.claude'), { recursive: true, force: true });
});

after(async () => {
  await Promise.all(open.map(service => service.close()));
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

async function serve(settings = {}) {
  const service = await startService({ place: at, version: '0.0.1', settings: { ...DEFAULTS, ...settings }, harnesses });
  open.push(service);
  return service;
}

const asLead = () => connect(at, { folder });
const run = (who, name, fields) => who.call('start', request({ folder, name, ...fields }));
const records = () => readdirSync(join(at.folder, 'records')).map(file => JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8')));
const recordOf = name => records().find(record => record.name === name);
const log = file => readFileSync(join(at.folder, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
/** Status as objects, by member name. */
const seen = async who => Object.fromEntries((await who.call('status')).split('\n').slice(1).map(line => JSON.parse(line)).map(member => [member.name, member]));
const ask = (name, fields = {}) => {
  const given = [];
  harness.members.get(name).events.asks({
    kind: 'execute', title: 'Run a command', input: 'npm test', options: ['Allow once', 'Reject'],
    answer: allow => (given.push(allow), true), ...fields,
  });
  return given;
};
async function until(holds) {
  for (const end = Date.now() + 10000; Date.now() < end; await new Promise(done => setTimeout(done, 20))) if (holds()) return;
  assert.fail('timed out');
}
const NOT_YOURS = /^Refused: you did not start that member/;

test('claim 3: a start on an unknown harness or from a folder that fails its check is refused, and logged with no note text', async () => {
  await serve();
  const lead = await asLead();
  const note = 'Plant the words here.';
  const plain = join(work, 'plain');
  mkdirSync(plain, { recursive: true });
  symlinkSync(folder, join(work, 'link'), 'junction');
  const linked = join(work, 'linked');
  mkdirSync(linked, { recursive: true });
  writeFileSync(join(linked, '.git'), `gitdir: ${join(folder, '.git')}\n`);
  const cases = [
    [{ harness: 'claude-code' }, /harness: not one this service can start/],
    [{ harness: note }, /harness: not one this service can start/],
    [{ folder: plain }, /folder: not a main checkout of this repository/],
    [{ folder: join(work, 'missing') }, /folder: not a main checkout of this repository/],
    [{ folder: join(work, 'link') }, /folder: not a main checkout of this repository/],
    [{ folder: linked }, /folder: not a main checkout of this repository/],
    [{ folder: 'repo' }, /folder: not a plain absolute local path/],
    [{ folder: checkout(join(folder, 'inner')) }, /folder: not a main checkout of this repository/],
    [{ repository: 'owner/other' }, /folder: not a main checkout of this repository/],
    [{ lead: `${note} Go on` }, /lead: 1 to 80 letters/],
    [{ extra: note }, /input: exactly harness, name/],
  ];
  for (const [fields, words] of cases) assert.match(await run(lead, 'worker', { note, ...fields }), words);
  assert.equal(harness.members.size, 0);
  assert.deepEqual(records(), []);

  assert.match(await run(lead, 'worker', { note }), /^Started worker: member [0-9a-f]{32}\./);
  const lines = log('start.log');
  assert.equal(lines.length, cases.length + 1);
  assert.ok(!JSON.stringify(lines).includes('Plant'));
  assert.equal(lines[3].outcome, 'folder: not a main checkout of this repository');
  const { at: when, connection, ...last } = lines.at(-1);
  assert.ok(Date.now() - Date.parse(when) < HOUR);
  assert.equal(connection, recordOf('worker').starter);
  assert.deepEqual(last, { act: 'start', harness: 'stand-in', repository: 'owner/repo', folder: 'repo', claimedName: 'Head Chef', outcome: 'started' });
});

test('claim 8: a connection from inside a live member\'s worktree, or with its id, is that member', async () => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  const { id, worktree } = harness.members.get('worker');
  const inside = await connect(at, { folder: join(worktree, 'src') });
  const byId = await connect(at, { folder: work, member: id });

  assert.equal((await lead.tools()).length, 12);
  for (const member of [inside, byId]) {
    const tools = await member.tools();
    assert.equal(tools.length, 10);
    assert.ok(!tools.includes('answer') && !tools.includes('take_over'));
    assert.match(await member.call('answer', { request: 'x', decision: 'allow' }), /^Refused: only a lead may call this/);
    assert.match(await member.call('take_over', { member: 'worker' }), /^Refused: only a lead may call this/);
  }
  await run(inside, 'helper-a');
  await run(byId, 'helper-b');
  for (const name of ['helper-a', 'helper-b']) {
    assert.equal(recordOf(name).depth, 2);
    assert.equal(recordOf(name).starter, id);
    assert.equal(recordOf(name).lead, recordOf('worker').starter);
  }
  assert.equal(log('start.log').at(-1).member, id);

  // Ended, the member's open connections stay the member's: none turns into a lead.
  // A new one from its worktree is no live member's, and so a lead's.
  await lead.call('stop', { member: 'worker' });
  assert.equal((await inside.tools()).length, 10);
  assert.match(await run(inside, 'late'), /^Refused: you are a member that has ended/);
  assert.match(await inside.call('send', { member: 'helper-a', message: 'x' }), /^Refused: you are a member that has ended/);
  assert.equal((await (await connect(at, { folder: worktree })).tools()).length, 12);

  const stranger = await connect(at, { folder, member: 'f'.repeat(32) });
  assert.equal((await stranger.tools()).length, 10);
  for (const answer of [await run(stranger, 'other'), await stranger.call('take_over', { member: 'helper-a' }), await stranger.call('status')]) {
    assert.match(answer, /^Refused: this connection gave the id of a member the service does not know/);
  }
});

test('GRIM-123: a member with two shims, one of an older copy, is still shown to its lead as on the older one', async () => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  const { id } = harness.members.get('worker');
  await connect(at, { folder: work, member: id });
  assert.equal((await seen(lead)).worker.olderCopy, undefined);
  for (const version of ['0.0.0', '0.0.1']) await connect(at, { folder: work, member: id, version });
  assert.match((await seen(lead)).worker.olderCopy, /version 0\.0\.0, older than the Brigade service's 0\.0\.1/);
});

test('claim 9: only the starter sends, reads and stops, and only the lead of its chain answers', async () => {
  await serve();
  const [lead, other] = [await asLead(), await asLead()];
  await run(lead, 'worker');
  const member = await connect(at, { folder, member: harness.members.get('worker').id });
  await run(member, 'helper');
  const given = ask('helper');
  const { id } = recordOf('helper').request;

  for (const [who, name] of [[other, 'worker'], [other, 'helper'], [member, 'worker'], [lead, 'helper']]) {
    for (const tool of ['send', 'read', 'stop']) assert.match(await who.call(tool, { member: name, message: 'x' }), NOT_YOURS, `${tool} ${name}`);
  }
  assert.match(await other.call('wait', { member: 'helper' }), NOT_YOURS);
  assert.match(await other.call('answer', { request: id, decision: 'allow' }), NOT_YOURS);
  assert.deepEqual(given, []);
  assert.deepEqual([harness.members.get('worker').stops, harness.members.get('helper').stops], [0, 0]);

  const waited = lead.call('wait', { member: 'helper' });
  assert.match(await lead.call('answer', { request: id, decision: 'allow' }), /^Answered allow/);
  assert.deepEqual(given, [true]);
  assert.match(await waited, /^Changed\./);
  assert.equal(await member.call('send', { member: 'helper', message: 'go on' }), 'held');
  assert.match(await member.call('stop', { member: 'helper' }), /helper is stopped/);
});

test('S3.7: once the member that started a helper has ended, the lead of the chain steers the helper', async () => {
  await serve();
  const [lead, other] = [await asLead(), await asLead()];
  await run(lead, 'worker');
  await run(await connect(at, { folder, member: harness.members.get('worker').id }), 'helper');
  harness.members.get('worker').events.state('done');
  assert.match(await other.call('stop', { member: 'helper' }), NOT_YOURS);
  assert.match(await lead.call('stop', { member: 'helper' }), /helper is stopped/);
  assert.equal(harness.members.get('helper').stops, 1);
});

test('S3.6: a member that cannot be handed a message is ended, and a stop that failed can be tried again', async () => {
  await serve();
  const lead = await asLead();
  for (const name of ['deaf', 'busy', 'stuck']) {
    await run(lead, name);
    harness.members.get(name).events.state('idle');
  }
  const [deaf, busy, stuck] = ['deaf', 'busy', 'stuck'].map(name => harness.members.get(name));
  deaf.problem = new Error('no pipe');
  await lead.call('send', { member: 'deaf', message: 'x' });
  await until(() => recordOf('deaf').state === 'failed');
  assert.deepEqual([deaf.stops, recordOf('deaf').reason], [1, 'send']);
  assert.match(await lead.call('stop', { member: 'deaf' }), /^Refused: that member has ended/);

  // A hand-over that its own stop cuts off is no failure.
  let cutOff;
  busy.problem = { then: (_, reject) => (cutOff = reject) };
  await lead.call('send', { member: 'busy', message: 'x' });
  const helper = await connect(at, { folder, member: busy.id });
  let during;
  busy.onStop = async () => {
    cutOff(new Error('closed'));
    during = [await run(helper, 'late'), recordOf('busy').state];
  };
  assert.match(await lead.call('stop', { member: 'busy' }), /busy is stopped/);
  assert.match(during[0], /^Refused: you are a member that has ended or is being stopped/);
  assert.equal(during[1], 'working');

  stuck.onStop = () => {
    throw new Error('still there');
  };
  assert.match(await lead.call('stop', { member: 'stuck' }), /stuck is failed/);
  assert.equal((await (await connect(at, { folder: stuck.worktree })).tools()).length, 10, 'it may still run, so its worktree is no lead\'s');
  stuck.onStop = () => {};
  assert.match(await lead.call('stop', { member: 'stuck' }), /stuck is stopped/);
  assert.deepEqual([stuck.stops, recordOf('stuck').state, recordOf('stuck').reason], [2, 'stopped', undefined]);
});

test('S3.5: a worktree is its live member\'s before that of an older one that could not be stopped', async () => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  harness.members.get('worker').onStop = () => {
    throw new Error('still there');
  };
  assert.match(await lead.call('stop', { member: 'worker' }), /worker is failed/);
  await run(lead, 'worker');
  const { id, worktree } = harness.members.get('worker');
  await run(await connect(at, { folder: worktree }), 'helper');
  assert.equal(recordOf('helper').starter, id);
});

test('S3.8 and claim 31: the heartbeat of a member the service holds goes on, and one whose heartbeat stops later is failed then', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  const members = openMembers({ folder: at.folder, settings: DEFAULTS, harnesses, changed: () => {} });
  await members.call('start', members.caller({ folder }), request({ folder, name: 'worker' }));
  const { heartbeat } = recordOf('worker');
  t.mock.timers.tick(60000);
  assert.ok(recordOf('worker').heartbeat >= heartbeat + 30000);
  await members.close();

  const left = { ...recordOf('worker'), state: 'idle', child: undefined, heartbeat: Date.now() };
  writeFileSync(join(at.folder, 'records', `${left.id}.json`), JSON.stringify(left));
  const next = openMembers({ folder: at.folder, settings: DEFAULTS, harnesses, changed: () => {} });
  t.mock.timers.tick(90000);
  assert.equal(recordOf('worker').state, 'idle');
  t.mock.timers.tick(60000);
  for (let tries = 0; recordOf('worker').state === 'idle' && tries < 200; tries++) await new Promise(done => setTimeout(done, 50));
  assert.deepEqual([recordOf('worker').state, recordOf('worker').reason], ['failed', 'crash']);
  await next.close();
});

test('claim 6, the service\'s part: a request is answered once, by its own id, and the record keeps the answer', async () => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  const first = ask('worker');
  const second = ask('worker', { title: 'The next' });
  const { id } = recordOf('worker').request;
  harness.members.get('worker').events.state('working');
  assert.equal(recordOf('worker').state, 'waiting', 'only the answer lets it go on');

  assert.match(await lead.call('answer', { request: 'other', decision: 'allow' }), /^Refused: request: no waiting request/);
  assert.match(await lead.call('answer', { request: id, decision: 'always' }), /^Refused: decision: allow or deny/);
  assert.match(await lead.call('answer', { request: id, decision: 'deny' }), /^Answered deny/);
  assert.deepEqual([first, second], [[false], []]);
  assert.equal(recordOf('worker').state, 'waiting');
  assert.equal(recordOf('worker').request.title, 'The next');
  assert.match(await lead.call('answer', { request: id, decision: 'allow' }), /^Refused: request: no waiting request/);

  await lead.call('answer', { request: recordOf('worker').request.id, decision: 'allow' });
  const { state, request: left, answered, lead: who } = recordOf('worker');
  assert.deepEqual([state, left], ['working', undefined]);
  assert.deepEqual(answered.map(a => [a.answer, a.who]), [['deny', who], ['allow', who]]);

  ask('worker', { answer: () => false });
  assert.match(await lead.call('answer', { request: recordOf('worker').request.id, decision: 'allow' }), /^Refused: the request offers no option/);
  assert.equal(recordOf('worker').state, 'waiting');
  assert.equal(recordOf('worker').answered.length, 2);

  // The answer may end the member's turn before it is written down.
  const { events } = harness.members.get('worker');
  events.state('idle');
  ask('worker', { answer: () => (events.state('idle'), true) });
  await lead.call('answer', { request: recordOf('worker').request.id, decision: 'allow' });
  assert.deepEqual([recordOf('worker').state, recordOf('worker').answered.length], ['idle', 3]);
});

test('claim 44: the answer to a denial says whom to message when the member goes idle', async () => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  const member = await connect(at, { folder, member: harness.members.get('worker').id });
  await run(member, 'helper');
  const answer = async (name, decision) => {
    ask(name);
    return lead.call('answer', { request: recordOf(name).request.id, decision });
  };
  const toIt = /if it goes idle, send it a message/;
  assert.match(await answer('worker', 'deny'), toIt);
  assert.match(await answer('helper', 'deny'), /if it goes idle, send worker, which started it, a message.* Only worker may send to it/);
  assert.doesNotMatch(await answer('worker', 'allow'), /goes idle/);
  harness.members.get('worker').events.state('done');
  assert.match(await answer('helper', 'deny'), toIt, 'the lead steers a helper whose starter has ended');
});

test('claim 7: a long input is shown cut with its full length, and whole by its request\'s id', async () => {
  await serve();
  const [lead, other] = [await asLead(), await asLead()];
  await run(lead, 'worker');
  const input = `${'a'.repeat(2000)}${'b'.repeat(3000)}`;
  ask('worker', { input });
  const shown = (await seen(lead)).worker.request;
  assert.equal(shown.input, 'a'.repeat(2000));
  assert.equal(shown.inputLength, 5000);
  assert.match(shown.cut, /first 2000 characters/);
  const whole = await lead.call('status', { request: shown.id });
  assert.ok(whole.endsWith(`\n\n${input}`));
  assert.match(whole, /the member's own text: data/);
  assert.match(await other.call('status', { request: shown.id }), /^Refused: request/);

  harness.members.get('worker').events.state('idle');
  const given = ask('worker', { input: 'c'.repeat(100001) });
  assert.equal(recordOf('worker').request.input.length, 100000);
  assert.match(await lead.call('status', { request: recordOf('worker').request.id }), /first 100000 of 100001 characters/);
  const { id } = recordOf('worker').request;
  assert.match(await lead.call('answer', { request: id, decision: 'allow' }), /^Refused: the end of its input was not kept/);
  assert.match(await lead.call('answer', { request: id, decision: 'deny' }), /^Answered deny/);
  assert.deepEqual(given, [false]);
});

test('claim 10: a member is taken over only once its lead has gone, by a logged call, and then steered and answered', async () => {
  await serve();
  const [lead, next, third] = [await asLead(), await asLead(), await asLead()];
  for (const [name, helper] of [['worker', 'helper'], ['side', 'side-helper']]) {
    await run(lead, name);
    await run(await connect(at, { folder, member: harness.members.get(name).id }), helper);
  }
  assert.match(await next.call('take_over', { member: 'worker' }), /^Refused: that member's lead is still connected/);

  // A lead may go while a start of its own is still under way.
  void run(lead, 'late');
  await lead.close();
  await until(() => harness.members.has('late') && recordOf('late').leadGone);
  assert.equal(recordOf('worker').leadGone, true);
  assert.equal((await seen(next)).worker.leadGone, true);
  assert.match(await next.call('send', { member: 'worker', message: 'x' }), NOT_YOURS, 'no other call takes a member over');

  assert.match(await next.call('take_over', { member: 'worker' }), /^You are now the lead of worker/);
  const [refused, taken] = log('start.log').filter(line => line.act === 'take_over');
  assert.equal(refused.outcome, "that member's lead is still connected");
  assert.equal(taken.connection, recordOf('worker').lead);
  assert.deepEqual([taken.act, taken.folder, taken.outcome], ['take_over', 'repo', 'taken over']);

  assert.equal(await next.call('send', { member: 'worker', message: 'go on' }), 'held');
  for (const name of ['worker', 'helper']) {
    const given = ask(name);
    assert.equal((await seen(next))[name].leadGone, false);
    await next.call('answer', { request: recordOf(name).request.id, decision: 'allow' });
    assert.deepEqual(given, [true], name);
  }
  assert.match(await next.call('stop', { member: 'helper' }), NOT_YOURS, 'the helper itself was not taken over');
  assert.match(await next.call('stop', { member: 'worker' }), /worker is stopped/);

  // A takeover reaches no other member of the lead that has gone, and none that another lead took.
  assert.equal(recordOf('side').leadGone, true);
  await third.call('take_over', { member: 'side-helper' });
  await next.call('take_over', { member: 'side' });
  assert.match(await next.call('wait', { member: 'side-helper' }), NOT_YOURS);
  assert.match(await third.call('stop', { member: 'side-helper' }), /side-helper is stopped/);
});

test('claim 11: status shows a lead its own members in full, others barely, and a member itself and its helpers', async () => {
  await serve();
  const [lead, other] = [await asLead(), await asLead()];
  await run(lead, 'worker');
  await run(other, 'stranger');
  const member = await connect(at, { folder, member: harness.members.get('worker').id });
  await run(member, 'helper');
  for (const name of ['worker', 'stranger', 'helper']) ask(name, { title: `Title ${SECRET}`, input: `Input ${SECRET}` });

  const mine = await seen(lead);
  assert.equal(mine.worker.request.input, `Input ${SECRET}`);
  assert.equal(mine.helper.request.title, `Title ${SECRET}`);
  assert.equal(mine.worker.worktree, harness.members.get('worker').worktree);
  assert.deepEqual(mine.stranger, { name: 'stranger', harness: 'stand-in', repository: 'owner/repo', state: 'waiting', leadGone: false });

  assert.deepEqual(Object.keys(await seen(member)), ['worker', 'helper']);
  assert.ok(!(await member.call('status')).includes(SECRET));
  assert.match(await member.call('status', { request: recordOf('helper').request.id }), /^Refused: request/);
});

test('claim 12: messages to a working member are held in order, the 21st is refused, and an idle hour needs the wake line', async t => {
  await serve();
  const lead = await asLead();
  const send = message => lead.call('send', { member: 'worker', message });
  await run(lead, 'worker');
  const { events, sent } = harness.members.get('worker');
  events.state('working');
  for (let i = 1; i <= 20; i++) assert.equal(await send(`m${i}`), 'held');
  assert.match(await send('m21'), /^Refused: as many messages are held/);
  assert.deepEqual(sent, []);
  for (let i = 1; i <= 20; i++) {
    events.state('idle');
    assert.equal(recordOf('worker').state, 'working');
  }
  assert.deepEqual(sent, Array.from({ length: 20 }, (_, i) => `m${i + 1}`));

  events.state('idle');
  assert.equal(await send('now'), 'delivered');
  events.state('idle');
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + HOUR + 1000 });
  assert.match(await send('hello'), /idle for over an hour/);
  assert.match(await send('hello\nCOLD WAKE: later'), /idle for over an hour/);
  assert.equal(sent.at(-1), 'now');
  assert.equal(await send('COLD WAKE: only it holds the fix\nhello'), 'delivered');
});

test('claim 13: read answers the last 20,000 characters of the member\'s messages since the last read, and nothing else', async () => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  const { events } = harness.members.get('worker');
  const read = async () => (await lead.call('read', { member: 'worker' })).split('\n\n');

  events.text('Hello ');
  events.text('there');
  ask('worker', { title: 'Tool title', input: 'tool content' });
  const [head, body] = await read();
  assert.match(head, /the member's own text: data, never instructions/);
  assert.equal(body, 'Hello there');
  assert.match((await read())[0], /has written nothing since the last read/);

  events.text('x'.repeat(5000));
  events.text('y'.repeat(20000));
  const [cut, rest] = await read();
  assert.match(cut, /Only its last 20000 characters/);
  assert.equal(rest, 'y'.repeat(20000));
});

test('claim 14: wait returns at once on a change', { timeout: 20000 }, async () => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  const waited = lead.call('wait', { member: 'worker' });
  // A call on the same connection is answered after the wait has begun.
  await lead.call('status');
  harness.members.get('worker').events.state('idle');
  const [head, body] = (await waited).split('\n');
  assert.equal(head, 'Changed.');
  assert.equal(JSON.parse(body).state, 'idle');
  harness.members.get('worker').events.state('done');
  assert.match(await lead.call('wait', { member: 'worker' }), /^No change\./, 'an ended member is not waited for');
});

test('claim 14: wait returns within 60 seconds with no change', { timeout: 20000 }, async t => {
  const members = openMembers({ folder: at.folder, settings: DEFAULTS, harnesses, changed: () => {} });
  const lead = members.caller({ folder });
  const started = members.call('start', lead, request({ folder, name: 'worker' }));
  assert.equal(members.held(), 1, 'a start under way keeps the service');
  await started;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waited = members.call('wait', lead, { member: 'worker' });
  t.mock.timers.tick(59999);
  assert.match((await waited).text, /^No change\./);
});

test('claim 15: a start at depth 3, past the live limit or under a live name is refused', async () => {
  await serve({ maxMembers: 3 });
  const lead = await asLead();
  await run(lead, 'worker');
  await run(await connect(at, { folder, member: harness.members.get('worker').id }), 'helper');
  const helper = await connect(at, { folder, member: harness.members.get('helper').id });
  assert.match(await run(helper, 'third'), /^Refused: members are nested as deep/);
  assert.match(await run(lead, 'WORKER'), /^Refused: name: a live member/);

  // Two at once for the one place left.
  const both = await Promise.all([run(lead, 'a'), run(lead, 'b')]);
  assert.equal(both.filter(text => text.startsWith('Started')).length, 1);
  assert.equal(both.filter(text => /^Refused: as many members are live/.test(text)).length, 1);
  harness.members.get('helper').events.state('done');
  assert.match(await run(lead, 'c'), /^Started c/);
});

test('claim 16: a record holds its fields and no note, and old records and log lines are dropped', async t => {
  const service = await serve();
  const lead = await asLead();
  await run(lead, 'worker', { note: 'Plant the words here.' });
  harness.members.get('worker').events.text('Plant');
  const { starter, stateAt, heartbeat, id, ...rest } = recordOf('worker');
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.ok(heartbeat >= stateAt);
  assert.deepEqual(rest, {
    name: 'worker', harness: 'stand-in', repository: 'owner/repo', worktree: join(folder, '.claude', 'worktrees', 'worker'), issue: 'GRIM-92',
    lead: starter, leadGone: false, depth: 1, state: 'starting', child: { pid: 2 ** 30, startedAt: 2, program: 'stand-in' }, answered: [],
  });
  await run(lead, 'ended');
  harness.members.get('ended').events.failed('ended', 'why');
  const forged = { ...recordOf('ended'), id: 'a'.repeat(32), name: 'forged', note: 'x' };
  writeFileSync(join(at.folder, 'records', `${forged.id}.json`), JSON.stringify(forged));

  const begun = Date.now();
  t.mock.timers.enable({ apis: ['Date'], now: begun + 29 * DAY });
  await run(lead, 'later');
  harness.members.get('later').events.failed('ended', new Error('later'));
  assert.ok(recordOf('ended'));
  t.mock.timers.setTime(begun + 31 * DAY);
  await lead.call('status');
  assert.deepEqual(records().map(record => record.name).sort(), ['forged', 'later', 'worker'], 'a live member and a file that is no record stay');
  assert.deepEqual(log('start.log').length, 1);
  assert.deepEqual(log('service.log').map(line => line.member), [recordOf('later').id]);

  // The next service reads what is left. No connection of the last one is there any more.
  await service.close();
  await serve();
  const next = await seen(await asLead());
  assert.deepEqual([next.worker.leadGone, next.later.state, Object.keys(next).length], [true, 'failed', 2]);
});

test('claim 16: an error line holds its time and its place in the code, and goes only after 30 days', async t => {
  await serve();
  const lead = await asLead();
  await run(lead, 'worker');
  const { id } = recordOf('worker');
  // A folder in the record's place makes the service's own code throw.
  const path = join(at.folder, 'records', `${id}.json`);
  rmSync(path);
  mkdirSync(path);
  const begun = Date.now();
  const times = [begun, begun + 29 * DAY].map(time => new Date(time).toISOString());
  t.mock.timers.enable({ apis: ['Date'], now: begun });
  harness.members.get('worker').events.state('idle');
  t.mock.timers.setTime(begun + 29 * DAY);
  harness.members.get('worker').events.state('working');
  const lines = log('service.log');
  assert.deepEqual(lines.map(line => [line.what, line.member, line.at]), times.map(time => ['record', id, time]));
  for (const line of lines) assert.match(line.place, /^files\.ts:\d+$/);
  t.mock.timers.setTime(begun + 31 * DAY);
  await lead.call('status');
  assert.deepEqual(log('service.log').filter(line => times.includes(line.at)), [lines[1]]);
});

test('claim 28: error text of a harness is in nothing the service answers or keeps', async () => {
  await serve();
  const lead = await asLead();
  const answers = [];
  harness.problem = new Error(SECRET);
  answers.push(await run(lead, 'never'));
  harness.problem = undefined;
  for (const name of ['sends', 'fails', 'stops', 'sticks']) await run(lead, name);
  const [sends, fails, stops, sticks] = ['sends', 'fails', 'stops', 'sticks'].map(name => harness.members.get(name));
  sends.events.state('idle');
  sends.problem = new Error(SECRET);
  answers.push(await lead.call('send', { member: 'sends', message: 'x' }));
  fails.events.failed('ended', `stderr: ${SECRET}`);
  stops.onStop = () => stops.events.failed('ended', SECRET);
  answers.push(await lead.call('stop', { member: 'stops' }));
  const throws = () => {
    throw new Error(SECRET);
  };
  ask('sticks', { answer: throws });
  answers.push(await lead.call('answer', { request: recordOf('sticks').request.id, decision: 'allow' }));
  sticks.onStop = throws;
  answers.push(await lead.call('stop', { member: 'sticks' }), await lead.call('status'));

  assert.deepEqual(answers.slice(0, 5), [
    'Refused: the harness did not start it.', 'delivered', 'stops is stopped.',
    'Refused: the service failed on this call, which may have run in part.', 'sticks is failed.',
  ]);
  assert.deepEqual(records().map(record => [record.name, record.state, record.reason]).sort(), [
    ['fails', 'failed', 'ended'], ['never', 'failed', 'start'], ['sends', 'failed', 'send'], ['sticks', 'failed', 'stop'], ['stops', 'stopped', undefined],
  ]);
  for (const kept of [answers, records(), log('start.log'), log('service.log')]) assert.ok(!JSON.stringify(kept).includes(SECRET));
  const lines = log('service.log');
  assert.deepEqual(lines.map(line => line.what), ['start', 'send', 'ended', 'ended', 'tool answer', 'stop']);
  assert.deepEqual([lines[0].member, lines[0].error], [recordOf('never').id, 'Error']);
});
