// What was held for a member that ends, and who is told (brigade-service C187 to C190): the service's real members on
// a mocked clock, with a harness that is a stand-in. A crash drops the clock's timers and opens the members again on the
// same folder, with no close.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { Adapter, Caller, Events } from './members.ts';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { request, standIn } from './stand-in.mts';
import { INBOX_SAYS } from './words.ts';

const OWNERS = 'Look at the moon.';

/** Lets what the last step began run on: nothing here waits for the clock or another program. */
const settle = async () => { for (let turn = 0; turn < 6; turn++) await new Promise(done => setImmediate(done)); };

/** A lead with the members `a`, which works, and `b`, and another lead. Each of them, and the owner, sends `a` a message, which is held. */
async function threeHeld(t: TestContext, { hasProgram = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'gbl-'));
  const checkout = join(home, 'repo');
  mkdirSync(checkout);
  let now = 1_800_000_000_000;
  const agent = standIn();
  const bothResumed = Promise.withResolvers<void>();
  let resumes = 0;
  const { start } = agent;
  const harness = Object.assign(agent, {
    /** Without a program on record, a member an earlier service left stays live until its heartbeat is stale. */
    async start(given: Parameters<typeof start>[0], events: Events) {
      const { child, ...running } = await start.call(agent, given, events);
      return { ...running, ...(hasProgram ? { child } : {}) };
    },
    refusal: async () => undefined,
    /** Set to leave each resume open until its member is stopped. */
    holdsResume: false,
    /** Set to fail each resume. */
    failsResume: false,
    async resume({ id, name, worktree, signal }: Parameters<NonNullable<Adapter['resume']>>[0], events: Events) {
      if (harness.failsResume) throw new Error('no session');
      if (harness.holdsResume) await new Promise((_, stopped) => signal.addEventListener('abort', () => stopped(new Error('stopped'))));
      const running = await harness.start({ id, input: { name } as never, worktree }, events);
      events.state('idle');
      if (++resumes === 2) bothResumed.resolve();
      return running;
    },
  });
  const open = () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now });
    return openMembers({ folder: join(home, 'data'), home, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness]]), changed: () => {} });
  };
  let members = open();
  t.after(async () => {
    await members.close();
    mock.timers.reset();
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const never = new AbortController().signal;
  const call = async (who: Caller, tool: string, args: object = {}): Promise<string> => {
    const answer = await members.call(tool, who, args as never, never);
    await settle();
    return 'refused' in answer ? `Refused: ${answer.refused}` : answer.text as string;
  };
  const connect = (folder: string) => members.caller({ version: '0.0.1', folder });
  const lead = connect(home), other = connect(home);
  // `b` first: a restart resumes them in this order, one at a time.
  for (const name of ['b', 'a']) {
    assert.match(await call(lead, 'start', request({ folder: checkout, name })), /^Started/);
    harness.members.get(name)!.events.session(`session-${name}`);
    harness.members.get(name)!.events.state('idle');
  }
  await call(other, 'status');
  const [a, b] = ['a', 'b'].map(name => harness.members.get(name)!);
  const peer = connect(b.worktree);
  a.events.state('working');
  for (const who of [lead, peer, other]) assert.equal(await call(who, 'send', { member: 'a', message: 'Look at the tides.' }), 'held');
  const ownerSends = await members.call('send', lead, { member: a!.id, message: OWNERS, surface: 'browser' } as never, never, undefined, 'owner');
  assert.equal('refused' in ownerSends ? ownerSends.refused : ownerSends.text, 'held');
  const ofOwner = () => members.messages(a!.id).messages.find(({ from }) => from === 'owner')?.delivery;
  /** What waits in a lead's inbox, taken out: the answer that carries it is written. */
  const inbox = (who: Caller) => {
    const { signal } = new AbortController();
    const told = members.inbox(who, undefined, signal).join('\n');
    members.written(signal, true);
    return told;
  };
  /** Ends the service as a signal does, with no restart. */
  const end = () => members.close();
  const forRestart = () => members.forRestart(true);
  const crash = async () => {
    now = Date.now() + 1000;
    mock.timers.reset();
    members = open();
    await settle();
  };
  const restart = async () => {
    members.forRestart(true);
    await members.close();
    await crash();
  };
  /** That lead's chat, on a connection of its own to the service that runs now. */
  const back = async (id: string) => {
    const who = connect(home);
    assert.match(await call(who, 'join_as_lead', { id }), new RegExp(`^You are Brigade lead ${id}`));
    return who;
  };
  /** Empties both leads' inboxes. */
  const forget = () => { for (const who of [lead, other]) inbox(who); };
  return { bothResumed: bothResumed.promise, call, crash, end, forRestart, restart, back, inbox, forget, ofOwner, ids: [lead, other].map(who => members.leadIdOf(who)) as [string, string], harness, lead, other, a: a!, b: b! };
}

/** News of a crash that names `a`: the members come in the order of their ids, which are random. */
const NAMES_A = /had messages held for them: (b, )?a[.,]/;
const count = (text: string, words: string) => text.split(words).length - 1;

for (const [how, ends] of [
  ['its lead stops it', ({ call, lead }) => call(lead, 'stop', { member: 'a' })],
  ['its program fails', async ({ a }) => { a.events.failed('ended'); await settle(); }],
] satisfies [string, (at: Awaited<ReturnType<typeof threeHeld>>) => Promise<unknown>][])
  test(`brigade-service C187 (GRIM-764): when ${how}, each sender of a message held for a member is told once that it never arrived`, async t => {
    const at = await threeHeld(t);
    at.forget();
    await ends(at);
    for (const who of [at.lead, at.other]) assert.equal(count(at.inbox(who), INBOX_SAYS.lostHeld('a', 1)), 1);
    assert.equal(count(at.b.sent.join('\n'), INBOX_SAYS.lostYours('a', 1)), 1);
    assert.equal(at.ofOwner(), 'lost');
    assert.deepEqual(at.a.sent, []);
  });

test('brigade-service C187 (GRIM-764): a restart hands over what is held, so nobody is told that it was lost', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.restart();
  await at.bothResumed;
  await settle();
  const a = at.harness.members.get('a')!;
  for (let turn = 0; turn < 5; turn++) {
    a.events.state('idle');
    await settle();
  }
  assert.deepEqual([count(a.sent.join('\n'), 'Look at the tides.'), count(a.sent.join('\n'), OWNERS), at.ofOwner()], [3, 1, 'delivered']);
  const told = [...at.harness.members.get('b')!.sent];
  for (const id of at.ids) told.push(at.inbox(await at.back(id)));
  assert.doesNotMatch(told.join('\n'), /never delivered|without handing over/);
});

test('brigade-service C187 (GRIM-764): a member stopped before a restart has resumed it tells the lead, for the messages of a member that has ended too', async t => {
  const at = await threeHeld(t);
  at.harness.holdsResume = true;
  await at.restart();
  const lead = await at.back(at.ids[0]);
  at.inbox(lead);
  assert.equal(await at.call(lead, 'stop', { member: 'a' }), 'a is stopped.');
  assert.equal(count(at.inbox(lead), INBOX_SAYS.lostHeld('a', 2)), 1);
  assert.equal(count(at.inbox(await at.back(at.ids[1])), INBOX_SAYS.lostHeld('a', 1)), 1, 'the file named the other lead');
  await at.call(lead, 'stop', { member: 'b' });
});

test('brigade-service C188 (GRIM-764): after a crash each lead is told once which members were live, and no wait ends for it', async t => {
  const at = await threeHeld(t);
  await at.call(at.lead, 'stop', { member: 'b' });
  at.forget();
  await at.crash();
  for (const id of at.ids) {
    const lead = await at.back(id);
    const waits = at.call(lead, 'wait');
    await settle();
    mock.timers.tick(60_000);
    assert.equal(await waits, INBOX_SAYS.none);
    assert.equal(count(at.inbox(lead), INBOX_SAYS.lostInCrash(['a'])), 1);
  }
});

test('brigade-service C187 (GRIM-764): a held message whose prompt fails as it is handed on is told as lost with the rest', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.a.problem = new Error('the prompt was refused');
  at.a.events.state('idle');
  await settle();
  for (const who of [at.lead, at.other]) assert.equal(count(at.inbox(who), INBOX_SAYS.lostHeld('a', 1)), 1);
  assert.deepEqual([at.a.sent, at.ofOwner()], [[], 'lost']);
});

test('brigade-service C188 (GRIM-764): a restart after a crash is told as no second one', async t => {
  const at = await threeHeld(t, { hasProgram: false });
  await at.crash();
  const [id] = at.ids;
  assert.equal(count(at.inbox(await at.back(id)), 'without handing over'), 1);
  await at.restart();
  assert.equal(at.inbox(await at.back(id)), '');
});

test('brigade-service C188 (GRIM-764): after a service that ended with no live member, no lead is told of a crash', async t => {
  const at = await threeHeld(t);
  for (const member of ['a', 'b']) await at.call(at.lead, 'stop', { member });
  await at.crash();
  for (const id of at.ids) assert.equal(at.inbox(await at.back(id)), '');
});

test('brigade-service C189 (GRIM-768): news of lost messages that no lead has taken crosses a restart, a second one too', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.call(at.lead, 'stop', { member: 'a' });
  await at.restart();
  await at.restart();
  for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 1)), 1);
});

test('brigade-service C189 (GRIM-768): news of a crash that no lead has taken crosses a restart', async t => {
  const at = await threeHeld(t);
  await at.crash();
  await at.restart();
  for (const id of at.ids) assert.match(at.inbox(await at.back(id)), NAMES_A);
});

test('brigade-service C189 (GRIM-768): a stop still under way as a restart begins tells each sender\'s lead', async t => {
  const at = await threeHeld(t);
  at.forget();
  const { promise, resolve } = Promise.withResolvers<void>();
  at.a.onStop = () => promise;
  const stops = at.call(at.lead, 'stop', { member: 'a' });
  await settle();
  const restarts = at.restart();
  await settle();
  resolve();
  await Promise.all([stops, restarts]);
  // The member that sent one ends with the service, so its lead hears for it.
  for (const [n, id] of at.ids.entries()) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 2 - n)), 1);
  assert.equal(at.ofOwner(), 'lost');
});

test('brigade-service C189 (GRIM-768): a member that ends before it reads that its message was lost leaves that to its lead', async t => {
  const at = await threeHeld(t);
  at.b.events.state('working');
  await at.call(at.lead, 'stop', { member: 'a' });
  at.forget();
  await at.call(at.lead, 'stop', { member: 'b' });
  assert.equal(count(at.inbox(at.lead), INBOX_SAYS.lostHeld('a', 1)), 1);
  assert.equal(at.inbox(at.other), '');
});

test('brigade-service C189 (GRIM-768): what a member that did not resume holds back is told as lost at the next restart', async t => {
  const at = await threeHeld(t);
  at.harness.failsResume = true;
  await at.restart();
  for (const id of at.ids) assert.match(at.inbox(await at.back(id)), /a did not resume, and holds back/);
  await at.restart();
  for (const [n, id] of at.ids.entries()) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostHeld('a', 2 - n)), 1);
});

for (const [how, set] of [['waits its turn to resume', 'holdsResume'], ['did not resume', 'failsResume']] as const)
  test(`brigade-service C190 (GRIM-768): after a crash soon after a restart, a member that ${how} and holds messages is named too`, async t => {
    const at = await threeHeld(t);
    at.harness[set] = true;
    await at.restart();
    await settle();
    for (const id of at.ids) at.inbox(await at.back(id));
    await at.crash();
    for (const id of at.ids) assert.match(at.inbox(await at.back(id)), NAMES_A);
    at.harness[set] = false;
    await at.crash();
    assert.doesNotMatch(at.inbox(await at.back(at.ids[0])), NAMES_A, 'the next crash names it no more');
  });

test('brigade-service C190 (GRIM-768): after a service that a signal ended, the members that held messages are named, and no other', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.end();
  await at.crash();
  for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostInCrash(['a'])), 1);
});

test('brigade-service C190 (GRIM-768): a member stopped while it waited to resume is named by no later crash', async t => {
  const at = await threeHeld(t);
  at.harness.holdsResume = true;
  await at.restart();
  const lead = await at.back(at.ids[0]);
  for (const member of ['a', 'b']) await at.call(lead, 'stop', { member });
  for (const id of at.ids) at.inbox(await at.back(id));
  await at.crash();
  for (const id of at.ids) assert.equal(at.inbox(await at.back(id)), '');
});
