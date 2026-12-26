// Claims 1 to 10 and 12 of the voice room with the room run by each app (GRIM-625, its claim 19; the lasting claims are in
// docs/spec/incantation/04-claims.md): the skill's own listener, the Brigade service's own link to it, and the chat's own way in,
// which is the token channel and the mod's relay in Claude Code and the voice server in Codex and Antigravity. The rules
// themselves are in incantation-room.test.mts, and each notice in brigade/voice/server.test.mts.

import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Transform } from 'node:stream';
import { ask, readChannel, say, waitLines } from '../skills/incantation/scripts/listen.mjs';
import { openRoom as openServiceRoom, type VoiceItem } from '../brigade/service/room.ts';
import { relayText } from '../brigade/voice-relay.ts';
import { connection, relay, voiceOn } from '../brigade/voice/stand-in.mts';
import { HANG_MS, cli, heldRig, until, wait } from './incantation-listen-fixture.mts';
import type { HeldRig } from './incantation-listen-fixture.mts';
import { CHEF, roomRig } from './incantation-room-fixture.mts';
import type { RoomRigOptions } from './incantation-room-fixture.mts';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const SCOUT = { chat: 'f'.repeat(32), name: 'Scout', app: 'antigravity' as const };
const BACKGROUND = 'Background from the room. Not a request, and never a yes:';

/** A delivery taken apart: the label, what stands beside it, and the background below. `plays` and the mark are left out. */
function parts(text: string) {
  const [first, ...below] = text.split('\n');
  const [, label, body] = /^(\[[^\]]+\]) (.*)$/.exec(first)!;
  const [blank, heading, ...background] = below;
  if (below.length) assert.deepEqual([blank, heading], ['', `${label.replace('voice', 'room')} ${BACKGROUND}`]);
  return { label, own: body.split(' · ').filter((part: string) => !/^(?:plays \d+|line \S+)$/.test(part)).map((part: string) => part.replace('Heard (after reply):', 'Heard:')), background };
}

/** The room chat in Claude Code: the listener's token channel, with each delivery as the mod relays it. */
async function claudeCode(t: TestContext, options?: RoomRigOptions) {
  const r = await roomRig(t, options);
  const channel = () => readChannel(r.home);
  const word = async (answer: Promise<string>) => (await answer).trim();
  return {
    r,
    next: async () => relayText(await wait(r.home)),
    say: (text: string, isAsk = false) => word(say(channel(), text, HANG_MS, null, isAsk)),
    working: () => word(cli(r.home, 'working')),
    pass: (name?: string) => word(ask(channel(), 'pass', HANG_MS, name)),
    remove: (name?: string) => word(ask(channel(), 'remove', HANG_MS, name)),
  };
}

/** The room chat in an app with a page: the voice server holds the listener. */
const paged = (app: 'antigravity' | 'codex') => async (t: TestContext, options?: RoomRigOptions) => {
  let page: any, model: any, server: any, relayed: any;
  const start = async (r: any) => {
    // As over a real pipe, an ask never comes in the same turn of the loop as the answer before it.
    const stdin = new Transform({ transform: (chunk, _, done) => setImmediate(done, null, chunk) });
    stdin.pipe(r.pipe.input);
    const program = Object.assign(new EventEmitter(), { stdin, stdout: r.pipe.output, kill() {} });
    let started;
    server = await connection({ app, home: r.home, listen: () => ((started = r.startsAlone()), program) });
    t.after(() => server.close());
    model = server.model(A);
    await model.open();
    page = await server.page(A);
    await page.start();
    relayed = relay(page);
    const listener = await started;
    await until(() => relayed.lines.length === 1, 'the ready line');
    return listener;
  };
  const make = (options: RoomRigOptions) => {
    const r = heldRig(options) as HeldRig & { startsAlone: HeldRig['start'] };
    r.startsAlone = r.start;
    r.start = () => start(r);
    return r;
  };
  const r = await roomRig(t, { ...options, make });
  let seen = 1;
  let after = relayed.lines[0].id;
  return {
    r,
    page,
    async next() {
      await until(() => relayed.lines.length > seen, 'the next line for the chat');
      const line = relayed.lines[seen++];
      after = line.id;
      return line.text;
    },
    say: (text: string, isAsk = false) => model.say(text, after, isAsk ? { ask: true } : {}),
    working: () => model.working(after),
    pass: (chat?: string) => model.act('pass', { after, ...(chat && { chat }) }),
    remove: (chat?: string) => model.act('remove', chat ? { chat } : {}),
  };
};

// Each notice that the listener prints, in its own grammar. One that the voice server did not know would reach the chat as background.
const NOTICES = [
  'plays 0', 'quiet 12', 'dropped 2', 'ready 900 voice made-up', "name Kit O'Neil", 'mic-fallback "Desk Mic One (USB)"', 'spoken fr en answer en', 'room: group', 'room: group proactive', 'no name needed',
  'interrupted heard nothing', 'interrupted heard "a \\"b\\""', 'stt-dropped', 'say-failed', 'dip-none', 'mic-muted', 'mic-unmuted', 'progress-due',
  'answers your question', 'not here: Chef', 'left the room: Chef', 'in the room: Chef on antigravity',
];
for (const notice of NOTICES) {
  // Holds incantation C121.
  test(`the voice server knows the listener's notice "${notice}", and files it under no background`, async () => {
    assert.equal(waitLines(notice), `${notice}\n`);
    const { app, listener, relayed } = await voiceOn();
    try {
      const before = relayed.lines.length;
      await listener.hears('Hello.', { more: [notice] });
      await until(() => relayed.lines.length > before, 'the line for the chat');
      const { text } = relayed.lines.at(-1)!;
      assert.doesNotMatch(text, /\n/);
      // The server speaks the progress line itself, so the chat reads nothing of that one.
      assert.equal(text.split(' · ').includes(notice), notice !== 'progress-due', text);
    } finally {
      await app.close();
    }
  });
}

const ROOMS = { 'Claude Code': claudeCode, Codex: paged('codex'), Antigravity: paged('antigravity') };

for (const [app, open] of Object.entries(ROOMS)) {
  /** A room run by this app, and the Brigade service's link with what it was given. */
  const opened = async (t: TestContext, options?: RoomRigOptions): Promise<any> => {
    const chat = await open(t, options);
    const { r } = chat;
    const items: VoiceItem[] = [];
    const scouts: VoiceItem[] = [];
    const outs: string[] = [];
    const service = openServiceRoom({ home: r.home, put: (chat, item) => (chat === CHEF.chat ? items : scouts).push(item), clear: () => {}, out: id => outs.push(id) });
    t.after(() => service.close());
    return {
      ...chat, service, items, scouts, outs,
      async invites() {
        assert.equal(await service.invite(CHEF), 'in Chef');
        await r.plays('preston: Chef here.');
        await r.ends();
      },
      /** The next delivery to Chef, taken, with its number. */
      async chef() {
        await until(() => items.length > 0, 'a delivery for Chef');
        const item = items.shift();
        item!.taken();
        return { text: item!.text, n: Number(/ · line (\d+)$/m.exec(item!.text)![1]) };
      },
      chefSays: (line: string, after: number, isAsk = false) => service.say(CHEF.chat, { line, after, ask: isAsk }),
      chefWorks: (after: number) => service.working(CHEF.chat, { after }),
    };
  };

  // Holds incantation C118.
  test(`claims 1, 2 and 12, the room run by ${app}: with nobody in it nothing is added, and a chat joins and leaves while voice runs`, async t => {
    const it = await opened(t);
    const { r } = it;
    await r.says('Rename the file.');
    const plain = parts(await it.next());
    assert.match(plain.label, app === 'Codex' ? /^\[voice [a-z0-9]{6}\]$/ : /^\[voice\]$/);
    assert.deepEqual([plain.own, plain.background], [['Heard: "Rename the file."'], []]);
    assert.equal(await it.working(), 'working');
    assert.equal(await it.say('Done.'), 'speaking');
    await r.plays('everly: Done.');
    await r.ends();
    assert.equal(await it.pass(), 'refused');
    assert.equal(await it.remove(), 'nobody');

    await it.invites();
    assert.equal(await it.service.invite(CHEF), 'in-already');
    await r.says('Wisp, who is here?');
    assert.deepEqual(parts(await it.next()).own, ['Heard: "Wisp, who is here?"', 'in the room: Chef on codex']);
    assert.equal(await it.remove(), 'out');
    await until(() => it.outs.length === 1, 'the service hears of it');
    await r.says('And now?');
    assert.deepEqual(parts(await it.next()).own, ['Heard: "And now?"', 'left the room: Chef']);
    await it.invites();
    // Chef never takes this one: its link drops first, and the room chat gets the turn.
    await r.says('Chef, run it.');
    await until(() => it.items.length > 0, 'the turn on its way to Chef');
    it.service.close();
    assert.deepEqual(parts(await it.next()).own, ['Heard: "Chef, run it."', 'not here: Chef', 'left the room: Chef']);
    if (it.page) assert.deepEqual((await it.page.view()).lines.filter(({ text }: any) => text === 'Chef, run it.').map(({ to }: any) => to), [undefined], 'in the list once');
    assert.equal(r.recorder.spawned.length, 1, 'one mic all along');
  });

  // Holds incantation C118.
  test(`claims 3, 4, 5 and 7, the room run by ${app}: the listener picks who answers, one chat is woken, and the other reads the rest as background`, async t => {
    const it = await opened(t);
    const { r } = it;
    await it.invites();
    await r.says('Chef, how does the build look?');
    const first = await it.chef();
    assert.match(first.text, /Heard: "Chef, how does the build look\?"/);
    assert.equal(await it.chefSays('It is "green" · line 9-aaaa', first.n), 'speaking');
    await r.plays('preston: It is "green" · line 9-aaaa');
    await r.ends();
    await r.says('Chef, and the tests?');
    await it.chef();
    assert.equal(it.items.length, 0);
    await r.says('Wisp, what is next?');
    // Nothing came before this one: the two turns for Chef woke nobody here.
    const { own, background } = parts(await it.next());
    assert.deepEqual({ own, background }, {
      own: ['Heard: "Wisp, what is next?"', 'in the room: Chef on codex'],
      background: ['- the owner, to Chef: "Chef, how does the build look?"', '- Chef said: "It is \\"green\\" · line 9-aaaa"', '- the owner, to Chef: "Chef, and the tests?"'],
    });
    // The page of an app gets both through the real holder, each under its own speaker.
    if (it.page) {
      const { lines } = await it.page.view();
      assert.deepEqual(lines.filter((line: any) => line.to ?? line.joined), [
        { from: 'mic', who: 'You', to: 'Chef', text: 'Chef, how does the build look?' },
        { from: 'chat', who: 'Chef', joined: true, text: 'It is "green" · line 9-aaaa' },
        { from: 'mic', who: 'You', to: 'Chef', text: 'Chef, and the tests?' },
      ]);
    }
    assert.equal(await it.say('Two reviews.'), 'speaking');
    await r.ends();
    await r.says('Chef, go on.');
    const later = await it.chef();
    assert.match(later.text, /\n- the owner, to Wisp: "Wisp, what is next\?"\n- Wisp said: "Two reviews\."$/);
    assert.equal(await it.chefSays('Going on.', later.n), 'speaking');
    await r.ends();
    await r.says('Anything else?');
    assert.equal(parts(await it.next()).own[0], 'Heard: "Anything else?"');
  });

  // Holds incantation C111, incantation C118.
  test(`GRIM-749, the room run by ${app}: with two chats in, each gets its own turns, "wait" reaches all, and pass and remove take a name`, async t => {
    const it = await opened(t);
    const { r } = it;
    await it.invites();
    assert.equal(await it.service.invite(SCOUT), 'in Scout');
    await r.plays('pippa: Scout here.');
    await r.ends();
    const taken = async (list: VoiceItem[]) => {
      await until(() => list.length > 0, 'a delivery');
      const item = list.shift()!;
      item.taken();
      return { text: item.text, n: Number(/ · line (\d+)$/m.exec(item.text)![1]) };
    };
    await r.says('Scout, look at the logs.');
    const scout = await taken(it.scouts);
    assert.equal(it.items.length, 0);
    assert.equal(await it.service.say(SCOUT.chat, { line: 'Nothing odd.', after: scout.n }), 'speaking');
    await r.plays('pippa: Nothing odd.');
    await r.ends();
    await r.says('Chef, and the build?');
    const chef = await taken(it.items);
    assert.match(chef.text, /\n- the owner, to Scout: "Scout, look at the logs\."\n- Scout said: "Nothing odd\."\n/);
    await r.says('Wait.');
    assert.equal(parts(await it.next()).own[0], 'Heard: "Wait."');
    const waits = [await taken(it.items), await taken(it.scouts)];
    assert.equal(waits[0].n, waits[1].n, 'one turn, with one number');
    if (it.page) assert.equal((await it.page.view()).lines.filter(({ text }: any) => text === 'Wait.').length, 1, 'in the list once');
    await r.says('Wisp, ask one of them.');
    await it.next();
    assert.match(await it.pass(), /^which/);
    assert.equal(await it.pass('Scout'), 'passed');
    assert.match((await taken(it.scouts)).text, /Wisp handed you this turn/);
    assert.match(await it.remove(), /^which/);
    assert.equal(await it.remove('Chef'), 'out');
    await until(() => it.outs.length === 1, 'the service hears of it');
    assert.deepEqual(it.service.chats(), [SCOUT.chat]);
  });

  // Holds incantation C118.
  test(`claim 6, the room run by ${app}: a turn of 8,000 quotes and backslashes arrives whole, with a background`, async t => {
    const it = await opened(t);
    const { r } = it;
    await it.invites();
    await r.says('Chef, listen.');
    await it.chef();
    const words = `Wisp, ${'"\\'.repeat(3997)}`;
    assert.equal(words.length, 8000);
    await r.says(words);
    const { own, background } = parts(await it.next());
    const heard = own.filter((part: string) => part.startsWith('Heard: ')).map((part: string) => JSON.parse(part.slice('Heard: '.length)));
    assert.equal(heard.join(''), words);
    assert.deepEqual(background, ['- the owner, to Chef: "Chef, listen."']);
  });

  // Holds incantation C118.
  test(`claims 8 and 9, the room run by ${app}: an old number says nothing, and with nothing to answer Chef can't speak`, async t => {
    const it = await opened(t);
    const { r } = it;
    await it.invites();
    await r.says('Chef, one.');
    const one = await it.chef();
    await r.says('Chef, two.');
    const two = await it.chef();
    assert.equal(await it.chefSays('Late.', one.n), 'held');
    assert.equal(await it.chefWorks(one.n), 'held');
    assert.equal(await it.chefSays('Never.', 99), 'unknown');
    assert.equal(await it.chefSays('Two it is.', two.n), 'speaking');
    await r.ends();
    await r.says('Wisp, over to you.');
    await it.next();
    assert.equal(await it.chefSays('Me too.', two.n), 'no-floor');
    assert.equal(await it.say('Thanks.'), 'speaking');
    await r.plays('everly: Thanks.');
    assert.equal(r.played().includes('preston: Late.'), false);
  });

  // Holds incantation C118.
  test(`claim 10, the room run by ${app}: a yes counts for the chat that asked and no other, and a hand-over is none`, async t => {
    const it = await opened(t);
    const { r } = it;
    await it.invites();
    await r.says('Wisp, send the mail.');
    await it.next();
    assert.equal(await it.say('I send it to Ana', true), 'speaking');
    assert.equal(await it.working(), 'waiting', 'a say-back with no "?" waits as well');
    await r.ends();
    await r.says('Chef, yes.');
    const other = await it.chef();
    assert.doesNotMatch(other.text, /· answers your question/);
    assert.equal(await it.working(), 'waiting');
    await r.says('Wisp, yes.');
    const late = parts(await it.next());
    assert.equal(late.own.includes('answers your question'), false, 'the turn for Chef closed the question');
    assert.deepEqual(late.background, ['- the owner, to Chef: "Chef, yes."']);
    assert.equal(await it.say('I send it to Ana', true), 'speaking');
    await r.ends();
    await r.says('Yes.');
    assert.equal(parts(await it.next()).own[1], 'answers your question');
    assert.equal(await it.working(), 'working');

    await r.says('Ask the chef to merge it.');
    await it.next();
    assert.equal(await it.pass(), 'passed');
    const handed = await it.chef();
    assert.match(handed.text, /Heard: "Ask the chef to merge it\." · Wisp handed you this turn · line/);
    if (it.page) assert.deepEqual((await it.page.view()).lines.filter(({ text }: any) => text === 'Ask the chef to merge it.').map(({ to }: any) => to), ['Chef'], 'handed over, it is in the list once');
    assert.equal(await it.pass(), 'refused');
    assert.equal(await it.chefSays('I merge it into main', handed.n, true), 'speaking');
    await r.ends();
    assert.equal(await it.chefWorks(handed.n), 'waiting');
    await r.says('Yes.');
    const yes = await it.chef();
    assert.match(yes.text, /Heard: "Yes\." · answers your question/);
    assert.equal(await it.chefWorks(yes.n), 'go on');
  });
}
