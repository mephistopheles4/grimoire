// What the random orders of tests/brigade-orders.test.mts cannot play of lost messages (brigade-service C190 and C192):
// events that overlap, a member that another one started, a harness that resumes nobody, damaged files. The service's real members run on a mocked clock,
// with a harness that is a stand-in. A crash drops the clock's timers and opens the members again on the
// same folder, with no close.

import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import type { Adapter, Caller, Events } from './members.ts';
import { openMembers } from './members.ts';
import { DEFAULTS } from './names.ts';
import { request, standIn } from './stand-in.mts';
import { INBOX_SAYS, REFUSALS, RESUME_SAYS } from './words.ts';

/** Lets what the last step began run on: nothing here waits for the clock or another program. */
const settle = async () => { for (let turn = 0; turn < 6; turn++) await new Promise(done => setImmediate(done)); };

/** A lead with the members `a`, which works, and `b`, and another lead. Each of them, and the owner, sends `a` a message, which is held. */
async function threeHeld(t: TestContext, { hasProgram = true } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'gbl-'));
  const checkout = join(home, 'repo');
  mkdirSync(checkout);
  let now = 1_800_000_000_000;
  const agent = standIn();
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
    /** Set to let the next service's harness resume nobody. */
    hasNoResume: false,
    /** What a resume that was stopped still waits for before it ends. */
    resumeEnds: undefined as Promise<void> | undefined,
    async resume({ id, name, worktree, signal }: Parameters<NonNullable<Adapter['resume']>>[0], events: Events) {
      if (harness.failsResume) throw new Error('no session');
      if (harness.holdsResume) {
        await new Promise<void>(stopped => signal.addEventListener('abort', () => stopped()));
        await harness.resumeEnds;
        throw new Error('stopped');
      }
      const running = await harness.start({ id, input: { name } as never, worktree }, events);
      events.state('idle');
      return running;
    },
  });
  const open = () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now });
    return openMembers({ folder: join(home, 'data'), home, version: '0.0.1', settings: DEFAULTS, harnesses: new Map([['stand-in', harness.hasNoResume ? { ...harness, resume: undefined } : harness]]), changed: () => {} });
  };
  let members = open();
  t.after(async () => {
    await members.close();
    mock.timers.reset();
    rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const never = new AbortController().signal;
  const call = async (who: Caller, tool: string, args: object = {}, presser?: 'owner'): Promise<string> => {
    const answer = await members.call(tool, who, args as never, never, undefined, presser);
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
  // The owner's own message, from the page that goes through this lead.
  const fromPage = await members.call('send', lead, { member: a!.id, message: 'Look at the moon.', surface: 'browser' } as never, never, undefined, 'owner');
  assert.equal('refused' in fromPage ? fromPage.refused : fromPage.text, 'held');
  const ofOwner = (id = a!.id) => members.messages(id).messages.find(({ from }) => from === 'owner')?.delivery;
  /** What waits in a lead's inbox, taken out: the answer that carries it is written. */
  const inbox = (who: Caller) => {
    const { signal } = new AbortController();
    const told = members.inbox(who, undefined, signal).join('\n');
    members.written(signal, true);
    return told;
  };
  /** What a lead's next answer says of the members that a restart resumed, or could not. */
  const notes = (who: Caller) => members.resumeNotes(who, undefined).join('\n');
  /** Ends the service as a signal does, with no restart. */
  const end = () => members.close();
  /** `change` runs while no service does. */
  const crash = async (change = () => {}) => {
    change();
    now = Date.now() + 1000;
    mock.timers.reset();
    members = open();
    await settle();
  };
  const restart = async (change?: () => void) => {
    members.forRestart(true);
    await members.close();
    await crash(change);
  };
  /** That lead's chat, on a connection of its own to the service that runs now. */
  const back = async (id: string) => {
    const who = connect(home);
    assert.match(await call(who, 'join_as_lead', { id }), new RegExp(`^You are Brigade lead ${id}`));
    return who;
  };
  /** That lead's shim, on its first connection after a restart: it names the one it had. */
  const reconnect = (who: Caller) => members.caller({ version: '0.0.1', folder: home, was: who.connection });
  const idOf = (who: Caller) => members.leadIdOf(who);
  /** Empties both leads' inboxes. */
  const forget = () => { for (const who of [lead, other]) inbox(who); };
  return { call, crash, end, connect: () => connect(home), connectTo: connect, file: (name: string) => join(home, 'data', name), restart, back, reconnect, idOf, inbox, notes, forget, ofOwner, ids: [lead, other].map(who => members.leadIdOf(who)) as [string, string], harness, lead, other, a: a!, b: b! };
}

/** News of a crash that names `a`: the members come in the order of their ids, which are random. */
const NAMES_A = /had messages held for them: (b, )?a[.,]/;
const count = (text: string, words: string) => text.split(words).length - 1;

test('brigade-service C192 (GRIM-764): after a crash each lead is told once which members were live, and no wait ends for it', async t => {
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

test('brigade-service C192 (GRIM-764): a restart after a crash is told as no second one', async t => {
  const at = await threeHeld(t, { hasProgram: false });
  await at.crash();
  const [id] = at.ids;
  assert.equal(count(at.inbox(await at.back(id)), 'as after a crash'), 1);
  await at.restart();
  assert.equal(at.inbox(await at.back(id)), '');
});

test('brigade-service C192 (GRIM-768): a stop still under way as a restart begins tells each sender\'s lead', async t => {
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

test('brigade-service C190 (GRIM-768): after a service that a signal ended, the members that held messages are named, and no other', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.end();
  assert.deepEqual(JSON.parse(readFileSync(at.file('holding.json'), 'utf8')), { members: [at.a.id], leads: [] });
  await at.crash();
  for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostInCrash(['a'])), 1);
});

test('brigade-service C190 (GRIM-768): a damaged holding.json stops no start and tells nobody', async t => {
  const at = await threeHeld(t);
  for (const member of ['a', 'b']) await at.call(at.lead, 'stop', { member });
  at.forget();
  const write = (text: string) => () => writeFileSync(at.file('holding.json'), text);
  for (const change of [write('{'), write('{}'), write('{"members":["a name"],"leads":[]}'), () => mkdirSync(at.file('holding.json'))]) {
    await at.crash(change);
    for (const id of at.ids) assert.equal(at.inbox(await at.back(id)), '');
  }
});

for (const [how, before, change] of [
  ['too old to use', () => {}, file => {
    const given = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...given, at: 1 }));
  }],
  ['never written', file => void mkdirSync(file), file => rmSync(file, { recursive: true })],
] satisfies [string, (file: string) => void, (file: string) => void][])
  test(`brigade-service C190 (GRIM-768): each lead is told what was held when the hand-over file is ${how}`, async t => {
    const at = await threeHeld(t);
    at.forget();
    const file = at.file('hand-over.json');
    before(file);
    await at.restart(() => change(file));
    for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostInCrash(['a'])), 1);
  });

test('brigade-service C192 (GRIM-768): a carried member that the next service cannot resume at all is told of to the other leads too', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.harness.hasNoResume = true;
  await at.restart();
  assert.equal(count(at.inbox(await at.back(at.ids[1])), INBOX_SAYS.lostHeld('a', 1)), 1);
});

test('brigade-service C192 (GRIM-768): another lead\'s message that the file gives no lead for counts as nobody\'s', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.harness.holdsResume = true;
  await at.restart(() => {
    const file = at.file('hand-over.json');
    const text = readFileSync(file, 'utf8');
    const without = text.replace(`"from":"${at.ids[1]}",`, '');
    assert.notEqual(without, text);
    writeFileSync(file, without);
  });
  const lead = await at.back(at.ids[0]);
  await at.call(lead, 'stop', { member: 'a' });
  assert.equal(count(at.inbox(lead), INBOX_SAYS.lostHeld('a', 2)), 1);
  assert.equal(at.inbox(await at.back(at.ids[1])), '');
  await at.call(lead, 'stop', { member: 'b' });
});

test('brigade-service C192 (GRIM-768): a lead that has since joined under another id is still told', async t => {
  const at = await threeHeld(t);
  at.forget();
  const third = at.connect();
  await at.call(third, 'status');
  const id = /You are Brigade lead ([0-9a-f]+)/.exec(await at.call(third, 'join_as_lead', { name: 'third' }))![1];
  await at.call(at.other, 'join_as_lead', { id });
  await at.call(at.lead, 'stop', { member: 'a' });
  assert.equal(count(at.inbox(at.other), INBOX_SAYS.lostHeld('a', 1)), 1);
});

// Holds brigade-service C195.
test('brigade-service C192 (GRIM-768): a member stopped during its resume stays stopped over a restart, and what it held is told as lost', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.harness.holdsResume = true;
  await at.restart();
  const lead = await at.back(at.ids[0]);
  assert.match(await at.call(lead, 'send', { member: 'b', message: 'Look at the tides.' }), /resuming/);
  const { promise, resolve } = Promise.withResolvers<void>();
  at.harness.resumeEnds = promise;
  const stops = at.call(lead, 'stop', { member: 'b' });
  await settle();
  const restarts = at.restart();
  await settle();
  resolve();
  await Promise.all([stops, restarts]);
  const next = await at.back(at.ids[0]);
  assert.equal(count(at.inbox(next), INBOX_SAYS.lostHeld('b', 1)), 1);
  assert.match(await at.call(next, 'send', { member: 'b', message: 'Still there?' }), /^Refused/);
  await at.call(next, 'stop', { member: 'a' });
});

test('brigade-service C190 (GRIM-771): news of a crash that names only a member whose record is gone hides no lost message to a lead', async t => {
  const at = await threeHeld(t);
  for (const member of ['a', 'b']) await at.call(at.lead, 'stop', { member });
  at.forget();
  const left = { members: [], messages: true, leads: [{ id: at.ids[0], news: [{ kind: 'crash', members: ['0'.repeat(at.a.id.length)] }] }] };
  await at.crash(() => writeFileSync(at.file('holding.json'), JSON.stringify(left)));
  for (const id of at.ids) assert.equal(count(at.inbox(await at.back(id)), INBOX_SAYS.lostInCrash([])), 1);
});

test('brigade-service C190 (GRIM-768): a service killed while it still ends its members leaves which of them held messages', async t => {
  const at = await threeHeld(t);
  at.forget();
  at.b.onStop = () => new Promise(() => {});
  void at.end();
  await settle();
  await at.crash();
  for (const id of at.ids) assert.match(at.inbox(await at.back(id)), NAMES_A);
});

test('brigade-service C193 (GRIM-770): what a carried member that cannot be resumed at all lost is still told after a second restart', async t => {
  const at = await threeHeld(t);
  at.harness.hasNoResume = true;
  await at.restart();
  await at.restart();
  assert.equal(count(at.notes(await at.back(at.ids[0])), RESUME_SAYS.notCarried('a')), 1);
});

test('brigade-service C190 (GRIM-770): a holding.json with a reason that no copy writes tells nobody', async t => {
  const at = await threeHeld(t);
  at.harness.failsResume = true;
  await at.restart();
  const file = at.file('holding.json');
  await at.crash(() => writeFileSync(file, readFileSync(file, 'utf8').replaceAll('"why":"program"', '"why":"a word"')));
  const lead = await at.back(at.ids[0]);
  assert.equal(at.notes(lead), '');
  assert.equal(count(await at.call(lead, 'status'), 'notResumed'), 0);
});

// Holds brigade-service C190.
for (const isRefused of [false, true])
  test(`brigade-service C192 (GRIM-772): news that a member's program ${isRefused ? 'refused' : 'has not taken yet'} is not lost in a crash`, async t => {
    const at = await threeHeld(t);
    at.b.events.state('working');
    await at.call(at.lead, 'stop', { member: 'a' });
    at.forget();
    // The program neither takes the news nor ends before the crash.
    at.b.problem = isRefused ? new Error('refused') : new Promise(() => {});
    at.b.onStop = () => new Promise(() => {});
    at.b.events.state('idle');
    await settle();
    await at.crash();
    for (const id of at.ids) assert.match(at.inbox(await at.back(id)), NAMES_A);
  });

test('brigade-service C192 (GRIM-772): a member that ends before it took news of a loss has its lead told, once', async t => {
  const at = await threeHeld(t);
  at.b.events.state('working');
  await at.call(at.lead, 'stop', { member: 'a' });
  at.forget();
  const { promise, reject } = Promise.withResolvers<void>();
  at.b.problem = promise;
  at.b.events.state('idle');
  await settle();
  at.b.events.failed('ended');
  reject(new Error('it has ended'));
  await settle();
  assert.equal(count(at.inbox(at.lead), INBOX_SAYS.lostHeld('a', 1)), 1);
});

test('brigade-service C192 (GRIM-772): news that a program refuses only after it was given its next message is told to the lead', async t => {
  const at = await threeHeld(t);
  at.b.events.state('working');
  assert.equal(await at.call(at.lead, 'send', { member: 'b', message: 'Look at the sun.' }), 'held');
  await at.call(at.lead, 'stop', { member: 'a' });
  at.forget();
  const { promise, reject } = Promise.withResolvers<void>();
  at.b.problem = promise;
  at.b.events.state('idle');
  await settle();
  at.b.problem = undefined;
  at.b.events.state('idle');
  await settle();
  assert.equal(at.b.sent.at(-1), 'Look at the sun.');
  reject(new Error('refused'));
  await settle();
  assert.equal(count(at.inbox(at.lead), INBOX_SAYS.lostHeld('a', 1)), 1);
});

test('brigade-service C192 (GRIM-772): what a member sent its helper is told to that member\'s lead of now, after a restart and a take-over', async t => {
  const at = await threeHeld(t);
  at.harness.members.get('b')!.events.state('working');
  assert.match(await at.call(at.connectTo(at.b.worktree), 'start', request({ folder: at.b.worktree, name: 'c' })), /^Started/);
  const c = at.harness.members.get('c')!;
  c.events.session('session-c');
  c.events.state('idle');
  c.events.state('working');
  assert.equal(await at.call(at.connectTo(at.b.worktree), 'send', { member: 'c', message: 'Look at the tides.' }), 'held');
  at.forget();
  at.harness.holdsResume = true;
  await at.restart();
  const next = await at.back(at.ids[1]);
  mock.timers.tick(11 * 60_000);
  assert.match(await at.call(next, 'take_over', { member: 'b' }), /^You are now the lead/);
  for (const member of ['b', 'c']) await at.call(next, 'stop', { member });
  assert.equal(count(at.inbox(next), INBOX_SAYS.lostHeld('c', 1)), 1);
  assert.equal(count(at.inbox(await at.back(at.ids[0])), 'c has ended'), 0);
  await at.call(next, 'stop', { member: 'a' });
});

for (const [what, isOver] of [['fails', false], ['ends well before a later one fails', true]] as const)
  test(`brigade-service C192 (GRIM-773): news of a loss, in a turn that ${what}, is told to the lead ${isOver ? 'no more' : 'once'}`, async t => {
    const at = await threeHeld(t);
    await at.call(at.lead, 'stop', { member: 'a' });
    at.forget();
    assert.equal(at.b.sent.length, 1, 'the news went out');
    if (isOver) {
      at.b.events.state('idle');
      at.b.events.state('working');
    }
    at.b.events.failed('turn');
    await settle();
    assert.equal(count(at.inbox(at.lead), INBOX_SAYS.lostHeld('a', 1)), isOver ? 0 : 1);
  });

// Holds brigade-service C122.
for (const isResumed of [false, true])
  test(`brigade-service C193 (GRIM-773): a lead whose member another took over ${isResumed ? 'hears nothing of what was held back, once that is delivered' : 'still hears what that member holds back'}`, async t => {
    const at = await threeHeld(t);
    at.forget();
    at.harness.failsResume = true;
    await at.restart();
    const next = await at.back(at.ids[1]);
    mock.timers.tick(11 * 60_000);
    for (const member of ['a', 'b']) assert.match(await at.call(next, 'take_over', { member }), /^You are now the lead/);
    // Its own message, and no other lead's.
    assert.equal(count(at.inbox(next), RESUME_SAYS.heldBack('a', 1)), 1);
    at.harness.failsResume = false;
    if (isResumed) assert.match(await at.call(next, 'resume', { member: 'a' }), /^Resumed a/);
    const told = at.inbox(await at.back(at.ids[0]));
    // The lead's own message, the owner's, and that of its member `b`.
    assert.equal(count(told, 'holds back'), isResumed ? 0 : 1);
    assert.equal(count(told, RESUME_SAYS.heldBack('a', 3)), isResumed ? 0 : 1);
  });

for (const how of ['a stop', 'a stop that ends first', 'a restart', 'a program that cannot be ended'] as const)
  test(`brigade-service C192 (GRIM-773): news of a loss that a harness refused is told to the lead once, also when ${how} meets it`, async t => {
    const at = await threeHeld(t);
    await at.call(at.lead, 'stop', { member: 'a' });
    at.forget();
    // The adapter tells of the refusal once the program has ended, which the service's own stop waits for too: either may be first.
    at.b.onStop = () => at.b.events.failed('turn');
    let lead = at.lead;
    if (how === 'a stop') await at.call(lead, 'stop', { member: 'b' });
    else if (how === 'a stop that ends first') {
      at.b.onStop = () => {};
      await at.call(lead, 'stop', { member: 'b' });
      at.b.events.failed('turn');
      await settle();
    } else if (how === 'a restart') {
      await at.restart();
      lead = await at.back(at.ids[0]);
    } else {
      at.b.onStop = () => {};
      at.b.events.failed('stop');
      await settle();
      await at.call(lead, 'stop', { member: 'b' });
    }
    assert.equal(count(at.inbox(lead), INBOX_SAYS.lostHeld('a', 1)), 1);
  });

for (const [how, end] of [
  ['resumed at the second try', async at => {
    assert.match(await at.call(at.lead, 'resume', { member: 'a' }), /^Refused/);
    at.harness.failsResume = false;
    assert.match(await at.call(at.lead, 'resume', { member: 'a' }), /^Resumed a/);
  }],
  ['stopped during a resume', async at => {
    Object.assign(at.harness, { failsResume: false, holdsResume: true });
    const resumes = at.call(at.lead, 'resume', { member: 'a' });
    await settle();
    await at.call(at.lead, 'stop', { member: 'a' });
    await resumes;
  }],
] satisfies [string, (at: Awaited<ReturnType<typeof threeHeld>>) => Promise<void>][])
  test(`brigade-service C193 (GRIM-773): no lead reads that a member holds messages back once it was ${how}`, async t => {
    const at = await threeHeld(t);
    at.forget();
    at.harness.failsResume = true;
    await at.restart();
    const lead = await at.back(at.ids[0]);
    await end({ ...at, lead });
    for (const who of [lead, await at.back(at.ids[1])]) assert.equal(count(at.inbox(who), 'holds back'), 0);
  });

for (const [what, isStopped] of [['fails', false], ['is refused as a stop ends the member', true]] as const)
  test(`brigade-service C192 (GRIM-774): the sender of a message whose turn ${what} hears once that it may not have been read`, async t => {
    const at = await threeHeld(t);
    await at.call(at.lead, 'stop', { member: 'a' });
    at.b.events.state('idle');
    await settle();
    at.b.events.state('idle');
    assert.equal(await at.call(at.other, 'send', { member: 'b', message: 'Look at the sun.' }), 'delivered');
    at.forget();
    if (isStopped) await at.call(at.lead, 'stop', { member: 'b' });
    at.b.events.failed('turn');
    at.b.events.failed('turn');
    await settle();
    assert.equal(count(at.inbox(at.other), INBOX_SAYS.unsureHeld('b', 1)), 1);
    assert.equal(count(at.inbox(at.lead), INBOX_SAYS.unsureHeld('b', 1)), 0);
  });

test('brigade-service C192 (GRIM-774): the member\'s own lead gets one line, that it ended and that its message may not have been read', async t => {
  const at = await threeHeld(t);
  at.b.events.state('idle');
  assert.equal(await at.call(at.lead, 'send', { member: 'b', message: 'Look at the sun.' }), 'delivered');
  at.forget();
  at.b.events.failed('turn');
  await settle();
  const told = at.inbox(at.lead);
  assert.equal(count(told, INBOX_SAYS.unsureHeld('b', 1)), 1);
  assert.equal(count(told, 'b '), count(INBOX_SAYS.unsureHeld('b', 1), 'b '), told);
  await at.restart();
  assert.equal(count(at.inbox(await at.back(at.ids[0])), 'broke off'), 0, 'told once over a restart');
});

test('brigade-service C192 (GRIM-774): a wait on the member that failed says that it changed, beside the news', async t => {
  const at = await threeHeld(t);
  at.b.events.state('idle');
  assert.equal(await at.call(at.lead, 'send', { member: 'b', message: 'Look at the sun.' }), 'delivered');
  at.forget();
  const waited = at.call(at.lead, 'wait', { member: 'b' });
  await settle();
  at.b.events.failed('turn');
  assert.match(await waited, /^Changed\. /);
});

test('brigade-service C192 (GRIM-774): a refusal told after the stop, for a peer in its turn, is not lost in a crash', async t => {
  const at = await threeHeld(t);
  at.a.events.state('idle');
  for (let turn = 0; turn < 4; turn++) {
    await settle();
    at.a.events.state('idle');
  }
  await settle();
  assert.equal(await at.call(at.connectTo(at.b.worktree), 'send', { member: 'a', message: 'Look at the sun.' }), 'delivered');
  at.b.events.state('working');
  at.forget();
  await at.call(at.lead, 'stop', { member: 'a' });
  at.a.events.failed('turn');
  await settle();
  at.b.onStop = () => new Promise(() => {});
  await at.crash();
  assert.match(at.inbox(await at.back(at.ids[0])), NAMES_A);
});

/** A member `c` in a turn, whose program takes messages mid-work, and one on its way into that turn until `taken` is called. */
async function inFlight(t: TestContext, send: (at: Awaited<ReturnType<typeof threeHeld>>, id: string) => Promise<string>) {
  const at = await threeHeld(t);
  at.harness.midWork = true;
  assert.match(await at.call(at.lead, 'start', request({ folder: at.b.worktree, name: 'c' })), /^Started/);
  const c = at.harness.members.get('c')!;
  c.events.session('session-c');
  c.events.state('working');
  const { promise, resolve } = Promise.withResolvers<void>();
  c.steerHold = promise;
  const sent = send(at, c.id);
  await settle();
  assert.equal(c.steerCalls, 1);
  at.forget();
  return { at, c, taken: async () => { resolve(); await sent; await settle(); } };
}

for (const isOver of [true, false])
  test(`brigade-service C192 (GRIM-783): a message taken while a request waits, ${isOver ? 'behind which the turn ended well, is told of to nobody' : 'in a turn still under way, is told of'} as the program ends`, async t => {
    const { at, c, taken } = await inFlight(t, (all, id) => all.call(all.other, 'send', { member: id, message: 'Look at the sun.' }));
    c.events.asks({ kind: 'execute', title: 'Run', input: '{}', options: [], answer: () => true });
    if (isOver) c.events.state('idle');
    await taken();
    c.events.failed('ended');
    await settle();
    assert.equal(count(at.inbox(at.other), INBOX_SAYS.unsureHeld('c', 1)), isOver ? 0 : 1);
  });

test('brigade-service C192 (GRIM-783): the owner\'s message that was marked as lost stays so when its program says late that it took it', async t => {
  const { at, c, taken } = await inFlight(t, (all, id) => all.call(all.lead, 'send', { member: id, message: 'Look at the sun.', surface: 'browser' }, 'owner'));
  c.events.failed('ended');
  await settle();
  assert.equal(at.ofOwner(c.id), 'lost');
  await taken();
  assert.equal(at.ofOwner(c.id), 'lost');
});

test('brigade-service C194 (GRIM-777): a helper that was taken over with its member keeps its new lead when the first one does not come back', async t => {
  const at = await threeHeld(t);
  assert.match(await at.call(at.connectTo(at.b.worktree), 'start', request({ folder: at.b.worktree, name: 'c' })), /^Started/);
  const c = at.harness.members.get('c')!;
  c.events.session('session-c');
  c.events.state('idle');
  await at.restart();
  const next = await at.back(at.ids[1]);
  assert.match(await at.call(next, 'take_over', { member: 'b' }), /^You are now the lead/);
  mock.timers.tick(11 * 60_000);
  assert.match(await at.call(at.connect(), 'take_over', { member: 'c' }), /^Refused: that member's lead is still connected/);
});

test('brigade-service C195 (GRIM-780): a member that is being stopped takes no answer to its request and no message, and the sender hears that it was lost', async t => {
  const at = await threeHeld(t);
  const asked = { kind: 'execute', title: 'Run', input: '{}', options: [], answer: () => true };
  await at.call(at.lead, 'stop', { member: 'a' });
  // The news of it has gone out, and `b` sits idle.
  at.b.events.state('idle');
  at.b.events.asks(asked);
  assert.equal(await at.call(at.other, 'send', { member: 'b', message: 'Look at the sun.' }), 'held');
  at.forget();
  const { promise, resolve } = Promise.withResolvers<void>();
  at.b.onStop = () => promise;
  const stops = at.call(at.lead, 'stop', { member: 'b' });
  await settle();
  const id = /"request":\{"id":"([0-9a-f]+)"/.exec(await at.call(at.lead, 'status'))?.[1];
  const answers = [];
  for (const [decision, presser] of [['deny'], ['owner'], ['allow', 'owner']] as const)
    answers.push(await at.call(at.lead, 'answer', { request: id, decision, ...(decision === 'deny' ? { reason: 'Not now.' } : {}) }, presser));
  at.b.events.withdrawn(asked);
  await settle();
  // Before any check, so that a red one leaves no stop under way.
  resolve();
  await stops;
  assert.ok(id, 'its request still showed');
  assert.deepEqual(answers, Array(3).fill(`Refused: ${REFUSALS.request}`));
  assert.ok(!at.b.sent.includes('Look at the sun.'), 'it was handed the message');
  assert.equal(count(at.inbox(at.other), INBOX_SAYS.lostHeld('b', 1)), 1);
});

for (const [how, change] of [
  ['with no member', undefined],
  ['whose hand-over file is damaged', (file: string) => writeFileSync(file, '{')],
] satisfies [string, ((file: string) => void) | undefined][])
  test(`brigade-service C193 (GRIM-780): a lead's own connection gives it its id and its inbox back after a restart ${how}`, async t => {
    const at = await threeHeld(t);
    if (!change) for (const member of ['a', 'b']) await at.call(at.lead, 'stop', { member });
    at.forget();
    if (!change) await at.call(at.other, 'send', { member: at.ids[0], message: 'Look at the sun.' });
    await at.restart(() => change?.(at.file('hand-over.json')));
    const lead = at.reconnect(at.lead);
    assert.match(at.inbox(lead), change ? NAMES_A : /Look at the sun\./);
    assert.equal(at.idOf(lead), at.ids[0]);
  });

test('brigade-service C193 (GRIM-780): after a crash a lead\'s earlier connection gives nothing back, and its id does', async t => {
  const at = await threeHeld(t);
  at.forget();
  await at.crash();
  const lead = at.reconnect(at.lead);
  assert.equal(at.inbox(lead), '');
  assert.notEqual(at.idOf(lead), at.ids[0]);
  assert.match(at.inbox(await at.back(at.ids[0])), NAMES_A);
});
