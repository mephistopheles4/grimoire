// "Open in terminal" (docs/adr/0094): what the service decides of a member's session in a window of the owner's. The claim
// numbers in the titles are those of GRIM-427's spec. The `Holds` comment above a test names the claim it holds in
// docs/spec/brigade-service/04-claims.md.
// The agent, the window's holder and the harness in it run in the test's own process, and the worktree is a plain folder
// (./terminal-kit.mts, ./fake-machine.mts).
// What only real programs can show is in ./terminal-programs.test.mts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { acpHarnesses } from './acp.ts';
import { freePort } from './free-port.mts';
import { DEFAULTS } from './names.ts';
import { LINUX_TERMINALS, makeOpener, pasted, unixEnv, windowsEnv } from './opener.ts';
import { guestThrough, roomOptions } from './phone-kit.mts';
import { connect, request, WINDOWS_FOLDER, whyOf } from './stand-in.mts';
import { A, agents, app, at, cameBack, close, CONVERSATION, folder, harness, home, inWindow, isLocked, isRunning, LIMIT, linesOf, OF_MODEL, OF_PAGE, open, opened, prompts, recordOf, refusedAs, RESUMES, runOne, seat, serve, setUp, startHolder, windows, WINDOWS, withWorker } from './terminal-kit.mts';
import { readTerminals, terminalEnv, TICKET_MS } from './terminal.ts';
import { cutShort, until } from './wait.mts';
import { onLines, parse, send } from './wire.ts';
import { NEXT_LINE, PANEL_REFUSALS, REFUSALS, RESUME_SAYS, TERMINAL_SAYS } from './words.ts';
import type { spawn, SpawnOptions } from 'node:child_process';
import type { LastTurn, LeftWindow } from './picks.ts';
import type { Service } from './service.ts';
import type { App, Own, Plan } from './terminal-kit.mts';
import type { KeptTerminal } from './terminal.ts';

setUp();

for (const [what, changed, card, told] of [
  ['takes them', undefined, 'opus, low', undefined],
  ['has the effort no more', { efforts: { opus: ['medium'] } }, 'opus, medium (started on low)', 'Its harness did not take what was kept for it: effort low.'],
] satisfies [string, Plan['offers'], string, string | undefined][])
  // Holds brigade-service C157, brigade-service C171.
  test(`GRIM-617: a member back from a terminal is put on the model and effort it started on, and where its harness ${what} its card and its lead's note say how it is`, LIMIT, async () => {
    // A program of the harness starts on its own first model and effort, also when it opens a session again.
    const offers = { efforts: { opus: ['medium', 'low'] } };
    const { lead } = await withWorker({}, { offers });
    const settings = async () => (await lead.tool('panel_snapshot', {}, OF_PAGE)).structuredContent.cards[0].settings;
    assert.equal(await settings(), 'opus, low');
    await opened(lead);
    writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, offers: changed ?? offers }));
    close();
    await until(() => agents().length === 2 && recordOf().state === 'idle' && readTerminals(at.folder).length === 0, 'it is idle again');
    assert.equal(await settings(), card);
    await lead.call('read');
    const note = lead.heard.join('\n');
    assert.match(note, /worker is back:/);
    if (told) assert.ok(note.includes(told), note);
    else assert.ok(!note.includes('started on'), note);
  });

/** A harness that opens each session on its own first model and effort, and whose sessions end on `turn`, with what it was asked for. */
const picking = (turn: () => LastTurn | undefined, own?: Own) => {
  const asked: (LeftWindow & { session: string })[] = [];
  return { asked, harnesses: harness({ ...own, lastTurn: async (session, window) => (asked.push({ session, ...window }), turn()) }) };
};
const TWO = { efforts: { sonnet: ['medium', 'high'], opus: ['medium', 'low'] } };
const choicesOf = (id: string) => JSON.parse(readFileSync(join(at.folder, 'choices', `${id}.json`), 'utf8'));
const cardOf = async (lead: App) => (await lead.tool('panel_snapshot', {}, OF_PAGE)).structuredContent.cards[0].settings;

// Holds brigade-service C172.
test("GRIM-628: the owner's pick in the terminal wins on the way back, its lead is told, and a later resume keeps it", LIMIT, async () => {
  const { harnesses, asked } = picking(() => ({ model: 'sonnet', effort: 'high' }));
  const { lead } = await withWorker({ harnesses }, { offers: TWO });
  const { id } = recordOf();
  assert.deepEqual(choicesOf(id), { model: 'opus', effort: 'low' });
  // Its transcript, as Antigravity's hook names it.
  const hook = net.connect(at.address);
  const replies: unknown[] = [];
  onLines(hook, line => replies.push(parse(line)?.brigade));
  send(hook, { brigade: 'hello', version: '0.0.1', folder, member: id });
  await until(() => replies.includes('welcome'), 'the hook is let in');
  send(hook, { brigade: 'burn_path', conversationId: 'session-1', transcriptPath: join(seat, 'session-1', 'transcript.jsonl') });
  await until(() => replies.includes('ok'), 'the hook is heard');
  hook.destroy();

  await opened(lead);
  assert.deepEqual(windows.choices, { model: 'opus', effort: 'low' }, 'the window opens on what the member runs on');
  const { openedAt } = (readTerminals(at.folder) as KeptTerminal[])[0];
  close();
  await until(() => agents().length === 2 && recordOf().state === 'idle' && readTerminals(at.folder).length === 0, 'it is idle again');
  assert.deepEqual(asked, [{ session: 'session-1', openedAt, transcripts: [join(seat, 'session-1', 'transcript.jsonl')] }]);
  assert.equal(await cardOf(lead), 'sonnet, high (started on opus and low)');
  assert.deepEqual(choicesOf(id), { model: 'sonnet', effort: 'high' });
  await lead.call('read');
  const note = lead.heard.join('\n');
  assert.ok(note.includes("The owner's terminal left it on model sonnet and effort high, and each later resume keeps that."), note);

  await lead.call('stop', { member: 'worker' });
  assert.match(await lead.call('resume', { member: 'worker' }), /Model sonnet and effort high are set, as kept for it\./);
  assert.equal(await cardOf(lead), 'sonnet, high');
  assert.equal(asked.length, 1, 'a resume with no terminal before it looks for no pick');
});

// Holds brigade-service C172.
test('GRIM-628: a member that was stopped before its terminal gets the pick at its next resume', LIMIT, async () => {
  const { harnesses, asked } = picking(() => ({ model: 'sonnet', effort: 'high' }));
  const { lead } = await withWorker({ harnesses }, { offers: TWO });
  await lead.call('stop', { member: 'worker' });
  await opened(lead);
  const firstAt = (readTerminals(at.folder) as KeptTerminal[])[0].openedAt;
  close();
  await until(() => readTerminals(at.folder).length === 0, 'its terminal is over');
  // A second window with no answer in it does not hide the pick of the first.
  await opened(lead);
  close();
  await until(() => readTerminals(at.folder).length === 0, 'its second terminal is over');
  assert.match(await lead.call('resume', { member: 'worker' }), /The owner's terminal left it on model sonnet and effort high/);
  assert.equal(asked.length, 1);
  assert.ok(asked[0].openedAt <= firstAt, 'from when the first window opened');
});

// Holds brigade-service C172.
test('GRIM-628: a stopped member whose harness must close its session gets the pick at once, and its lead is told', LIMIT, async () => {
  const { harnesses } = picking(() => ({ model: 'sonnet', effort: 'high' }), { closesSession: true });
  const { lead } = await withWorker({ harnesses }, { offers: TWO, capabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {} } } });
  await lead.call('stop', { member: 'worker' });
  await opened(lead);
  close();
  await until(() => readTerminals(at.folder).length === 0 && !isLocked(), 'it is let go');
  assert.deepEqual([recordOf().state, choicesOf(recordOf().id)], ['stopped', { model: 'sonnet', effort: 'high' }]);
  await lead.call('read');
  const note = lead.heard.join('\n');
  assert.ok(note.includes("It is stopped, as it was before. The owner's terminal left it on model sonnet and effort high"), note);
});

// Holds brigade-service C172.
test('GRIM-628: a pick in a terminal that closed while no service ran is found at the next resume', LIMIT, async () => {
  const { harnesses } = picking(() => ({ model: 'sonnet', effort: 'high' }));
  const { lead, service } = await withWorker({ harnesses }, { offers: TWO });
  await opened(lead);
  await service!.close();
  open.length = 0;
  close();
  await serve({ harnesses });
  const next = await app(cameBack());
  await until(async () => (await next.view()).state === 'stopped', 'it is known to have ended');
  assert.match(await next.call('resume', { member: 'worker' }), /The owner's terminal left it on model sonnet and effort high/);
});

for (const [what, turn, offers, card] of [
  ['the last answer ran on what the member started on', { model: 'opus', effort: 'low' }, TWO, 'opus, low'],
  ['the model is not offered', { model: 'other-9', effort: 'high' }, { ...TWO, ids: {} }, 'opus, low'],
  ['the harness refuses it', { model: 'sonnet' }, { ...TWO, fails: { model: 'error' } }, 'sonnet, medium (started on opus and low)'],
] satisfies [string, LastTurn, NonNullable<Plan['offers']> & { ids?: Record<string, string>; fails?: { model: string } }, string][])
  // Holds brigade-service C172.
  test(`GRIM-628: where ${what}, nothing is taken for a pick`, LIMIT, async () => {
    const { harnesses } = picking(() => turn);
    const { lead } = await withWorker({ harnesses }, { offers: TWO });
    await opened(lead);
    writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, offers }));
    close();
    await until(() => agents().length === 2 && recordOf().state === 'idle' && readTerminals(at.folder).length === 0, 'it is idle again');
    assert.equal(await cardOf(lead), card);
    assert.deepEqual(choicesOf(recordOf().id), { model: 'opus', effort: 'low' });
    await lead.call('read');
    assert.ok(!lead.heard.join('\n').includes("The owner's terminal left it on"), 'the lead is told of no pick');
  });

// Holds brigade-service C172.
test('GRIM-628: a pick of the effort alone keeps the model, and a pick of the model alone keeps the effort where it can', LIMIT, async () => {
  const turns = [{ model: 'opus', effort: 'medium' }, { model: 'sonnet' }];
  const { harnesses } = picking(() => turns.shift());
  const { lead } = await withWorker({ harnesses }, { offers: { efforts: { sonnet: ['high', 'medium'], opus: ['low', 'medium'] } } });
  for (const kept of [{ model: 'opus', effort: 'medium' }, { model: 'sonnet', effort: 'medium' }]) {
    const before = agents().length;
    await opened(lead);
    close();
    await until(() => agents().length === before + 1 && recordOf().state === 'idle' && readTerminals(at.folder).length === 0, 'it is idle again');
    assert.deepEqual(choicesOf(recordOf().id), kept);
  }
});

// Holds brigade-service C162.
test('claims 5 and 16: a card offers the terminal only while the service would open one', LIMIT, async () => {
  const { lead } = await withWorker();
  const acts = async () => (await lead.tool('panel_snapshot', {}, OF_PAGE)).structuredContent.cards[0].member?.acts;
  assert.deepEqual(await acts(), ['stop', 'terminal']);
  windows.opens = false;
  const press = lead.press('panel_open_terminal');
  await until(() => windows.tickets.length === 1, 'its window is opening');
  assert.deepEqual(await acts(), ['stop'], 'not while a window opens');
  startHolder(windows.words!);
  assert.deepEqual(await press, { said: TERMINAL_SAYS.opened('worker') });
  await until(() => inWindow().length === 1 && (readTerminals(at.folder) as KeptTerminal[])[0]?.child, 'the harness runs in the window');
  assert.deepEqual(await acts(), ['take_back']);
  const chat = (await lead.tool('panel_open_member', { member: recordOf().id }, OF_PAGE)).content[0].text;
  assert.ok(chat.startsWith(refusedAs(REFUSALS.terminalHeld)), chat);
  close();
  await until(async () => (await acts()).includes('terminal'), 'it is offered again once the member is back');
  assert.deepEqual(await acts(), ['stop', 'terminal']);

  // With a card of the lead's, a stopped member is still drawn.
  await lead.call('set_roster', { cards: [{ title: 'worker', work: 'GRIM-1', settings: 'opus', status: 'working' }], todos: [] });
  await lead.call('stop', { member: 'worker' });
  assert.deepEqual(await acts(), ['terminal']);
  const asker = await connect(at, { folder });
  assert.match(await asker.call('rejoin', { member: 'worker' }), /request [0-9a-f]{32}/);
  assert.deepEqual(await acts(), [], 'not while a session asks to rejoin as it');
  assert.equal(await lead.press('panel_open_terminal'), refusedAs(REFUSALS.terminalRejoin));
});

// Holds brigade-service C162.
test('a system with no known terminal offers none', LIMIT, async () => {
  const { lead } = await withWorker({ web: { platform: 'freebsd' } });
  assert.deepEqual((await lead.tool('panel_snapshot', {}, OF_PAGE)).structuredContent.cards[0].member.acts, ['stop']);
  assert.equal(await lead.press('panel_open_terminal'), refusedAs(REFUSALS.terminalHarness));
});

// Holds brigade-service C155.
test('claim 2: with no holder the member works on, the owner gets the command, and no answer but that one holds the ticket', LIMIT, async t => {
  windows.opens = false;
  const { lead } = await withWorker();
  await lead.call('send', { member: 'worker', message: 'hang' });
  await until(() => recordOf().state === 'working', 'it is in a turn');
  assert.match(await lead.call('send', { member: 'worker', message: 'say later' }), /^held/);
  const { heldMessages } = await lead.view();
  assert.equal(heldMessages, 1);
  cutShort(t, 20_000);
  const { said, command } = await lead.press('panel_open_terminal');
  const [ticket] = windows.tickets;
  assert.equal(said, TERMINAL_SAYS.noWindow('worker'));
  assert.equal(command, pasted(windows.words!));
  assert.match(ticket, /^[0-9a-f]{32}$/);
  assert.deepEqual([recordOf().state, isRunning(agents()[0].pid), agents().length, (await lead.view()).heldMessages], ['working', true, 1, heldMessages]);
  const snapshot = JSON.stringify(await lead.tool('panel_snapshot', {}, OF_PAGE));
  for (const text of [snapshot, await lead.call('status'), await lead.call('view')]) assert.ok(!text.includes(ticket));
  for (const file of readdirSync(at.folder, { recursive: true, withFileTypes: true })) if (file.isFile()) assert.ok(!readFileSync(join(file.parentPath, file.name), 'utf8').includes(ticket), file.name);

  // A second press makes the first window's ticket worthless, and a ticket in use is good for no other window.
  windows.opens = true;
  await opened(lead);
  for (const old of [ticket, windows.tickets.at(-1)]) {
    startHolder(windows.words!.with(3, old!));
    await until(() => windows.said!.includes(REFUSALS.terminalTicket), 'the late window is refused');
    assert.ok(windows.said!.includes(NEXT_LINE.trim()));
  }
  close();
  await until(() => prompts().at(-1).endsWith('say later'), 'it is back, with its message');
});

// Holds brigade-service C158.
test('claim 6: only the owner opens a terminal or takes a member back', LIMIT, async () => {
  const { lead } = await withWorker();
  for (const tool of ['panel_open_terminal', 'panel_take_back']) {
    const answer = await lead.tool(tool, { member: recordOf().id }, OF_MODEL);
    assert.equal(whyOf(answer.content[0].text), refusedAs(PANEL_REFUSALS.ownerOnly));
  }
  assert.equal(windows.tickets.length, 0);
  assert.equal(await lead.press('panel_take_back'), refusedAs(REFUSALS.terminalNone));
  assert.equal(await lead.press('panel_open_terminal', 'nobody'), refusedAs(REFUSALS.member));
});

// Holds brigade-service C158.
test("GRIM-680: a member that a guest opens in a terminal is told of under the guest's name, there and back", LIMIT, async () => {
  const port = await freePort();
  const room = { settings: { ...DEFAULTS, phonePort: port }, phone: roomOptions };
  const { lead, web, service } = await withWorker(room);
  await lead.tool('panel_open_browser', {}, OF_PAGE);
  const page = await web.signIn();
  const { guest, call } = await guestThrough(page, port);
  const chat = (await page.snapshot()).leads[0].lead;
  const before = inWindow().length;
  assert.deepEqual(await call('panel_open_terminal', { lead: chat, member: recordOf().id }), { data: { said: TERMINAL_SAYS.opened('worker') } });
  await until(() => inWindow().length > before, 'the harness runs in the window');
  assert.equal(await lead.call('send', { member: 'worker', message: 'say one' }), TERMINAL_SAYS.holding('worker', guest));
  close();
  await until(async () => {
    await lead.call('status');
    return lead.heard.some(text => text.includes(`worker is back: someone who joined the phone room, ${guest}, had it in a terminal`));
  }, 'the lead hears that it is back');
  assert.ok(lead.heard.some(text => text.includes(TERMINAL_SAYS.toLead('worker', guest))));
  await until(() => prompts().some(text => text.endsWith(TERMINAL_SAYS.goOn(guest))), 'the member hears who had it');
  await until(() => recordOf().state === 'idle', 'and has answered');
  assert.ok(!lead.heard.some(text => text.includes('The owner opened worker')));

  // The name outlives the service that opened it.
  const count = inWindow().length;
  assert.deepEqual(await call('panel_open_terminal', { lead: chat, member: recordOf().id }), { data: { said: TERMINAL_SAYS.opened('worker') } });
  await until(() => inWindow().length > count, 'the harness runs in the window again');
  await until(() => (readTerminals(at.folder) as KeptTerminal[])[0]?.child, 'its process is kept');
  await service!.close();
  open.length = 0;
  close();
  // The room is still on, and with its own options the next service would read the computer's network.
  await serve(room);
  const next = await app(cameBack());
  await until(async () => (await next.view()).state === 'stopped', 'it is known to have ended');
  await next.call('read');
  assert.ok(next.heard.some(text => text.includes(TERMINAL_SAYS.endedMeanwhile('worker', guest))));
});

// Holds brigade-service C158.
test('GRIM-724: whoever joined by phone opens an Antigravity member in a terminal too', LIMIT, async () => {
  const port = await freePort();
  writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES }));
  const { web } = await serve({ settings: { ...DEFAULTS, phonePort: port }, phone: roomOptions, harnesses: new Map([['antigravity', harness().get('fake')!]]) });
  const lead = await app();
  assert.match(await lead.call('start', request({ harness: 'antigravity', folder })), /^Started worker/);
  await until(() => recordOf()?.state === 'idle', 'the member is idle');
  await lead.tool('panel_open_browser', {}, OF_PAGE);
  const page = await web.signIn();
  const { call } = await guestThrough(page, port);
  const chat = (await page.snapshot()).leads[0].lead;
  assert.deepEqual(await call('panel_open_terminal', { lead: chat, member: recordOf().id }), { data: { said: TERMINAL_SAYS.opened('worker') } });
  await until(() => inWindow().length > 0, 'the harness runs in the window');
});

// Holds brigade-service C156.
test('claim 9: Take back ends the program in the terminal, and a paused member comes back paused', LIMIT, async () => {
  const { lead } = await withWorker();
  await lead.call('pause', { member: 'worker' });
  const warmth = async () => (await lead.tool('panel_snapshot', {}, OF_PAGE)).structuredContent.cards[0].graph?.warmUntil;
  assert.equal(typeof await warmth(), 'number');
  const shown = await opened(lead);
  assert.equal(existsSync(join(at.folder, 'turns', `${recordOf().id}.json`)), false);
  assert.equal(await warmth(), undefined, "nobody sees the owner's turns in the terminal");
  const count = prompts().length;
  assert.deepEqual(await lead.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  assert.equal(isRunning(shown.pid), false, 'the program in the terminal has ended');
  await until(() => recordOf().state === 'idle' && readTerminals(at.folder).length === 0, 'it is back');
  assert.equal(prompts().length, count, 'nothing goes to a paused member');
  assert.equal(await warmth(), undefined, 'and coming back is no turn');
  await lead.call('send', { member: 'worker', message: 'say on' });
  await until(() => prompts().length === count + 2, 'the send ends the pause');
  assert.ok(prompts().at(-2).endsWith(TERMINAL_SAYS.goOn()) && prompts().at(-1).endsWith('say on'));
});

// Holds brigade-service C157.
test('claim 10: a member that was stopped is stopped again after the terminal, with no program started', LIMIT, async () => {
  const { lead } = await withWorker();
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  assert.equal(isLocked(), false);
  await opened(lead);
  assert.equal(isLocked(), true);
  close();
  await until(() => readTerminals(at.folder).length === 0 && !isLocked(), 'it is let go');
  assert.deepEqual([recordOf().state, agents().length], ['stopped', 1]);
});

// Holds brigade-service C157.
test('claim 10: a stopped member whose harness must close its session is opened, closed and stopped again', LIMIT, async () => {
  const { lead } = await withWorker({ harnesses: harness({ closesSession: true }) }, { capabilities: { loadSession: true, sessionCapabilities: { resume: {}, close: {} } } });
  assert.equal(await lead.call('stop', { member: 'worker' }), 'worker is stopped.');
  const closes = () => linesOf('seen.jsonl').filter(({ method }) => method === 'session/close').length;
  const before = closes();
  await opened(lead);
  close();
  await until(() => readTerminals(at.folder).length === 0 && !isLocked(), 'it is let go');
  assert.deepEqual([recordOf().state, agents().length, closes()], ['stopped', 2, before + 1]);
  assert.equal(isRunning(agents()[1].pid), false, 'the program has ended');
});

// Holds brigade-service C159.
test('claims 11 and 12: a service that restarts on a yes leaves the terminal open, and the next one holds the member with its messages', LIMIT, async () => {
  const { lead, service } = await withWorker();
  const shown = await opened(lead);
  await lead.call('send', { member: 'worker', message: 'say later' });
  lead.restart('9.9.9');
  await until(async () => /is installed/.test(await lead.call('restart')), 'the newer copy waits');
  await lead.call('restart', { confirm: 'yes' });
  assert.equal(await service!.done, 'restart');
  open.length = 0;
  assert.equal(isRunning(shown.pid), true);
  assert.equal(recordOf().state, 'stopped', 'an older copy reads an ordinary stopped member');

  await serve();
  const next = await app(cameBack());
  assert.equal((await next.view()).state, 'in terminal');
  assert.equal(await next.call('resume', { member: 'worker' }), refusedAs(REFUSALS.terminalHeld));
  assert.equal(agents().length, 1);
  const count = prompts().length;
  assert.deepEqual(await next.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  await until(() => prompts().length === count + 2, 'the line and the message went out');
  assert.ok(prompts().at(-1).endsWith('say later'));
  assert.equal(isRunning(shown.pid), false, 'the program in the terminal has ended');
});

for (const [way, change] of [
  ['its lead rejoined by its id', async (lead: App) => {
    const [, id] = /You are Brigade lead ([0-9a-f]+)/.exec(await lead.call('status'))!;
    await lead.close();
    await (await app()).call('join_as_lead', { id });
  }],
  ['an earlier restart brought its lead back', async (lead: App, service: Service) => {
    await service.close();
    open.length = 0;
    await serve();
    await (await app(cameBack())).call('status');
  }],
] satisfies [string, (lead: App, service: Service) => Promise<void>][]) test(`claim 11: the next service holds the member also when ${way}`, LIMIT, async () => {
  const { lead, service } = await withWorker();
  const { lead: before } = recordOf();
  const shown = await opened(lead);
  await change(lead, service!);
  assert.notEqual(recordOf().lead, before);
  await Promise.all(open.splice(0).map(one => one.close()));
  await serve();
  const next = await app(cameBack());
  assert.equal((await next.view()).state, 'in terminal');
  for (const tool of ['take_over', 'resume']) assert.equal(await next.call(tool, { member: 'worker' }), refusedAs(REFUSALS.terminalHeld), tool);
  assert.deepEqual([isRunning(shown.pid), agents().length], [true, 1]);
  assert.deepEqual(await next.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  assert.equal(isRunning(shown.pid), false, 'the program in the terminal has ended');
});

// Holds brigade-service C159.
test('claim 11: a restart toward an older copy is refused while a terminal is open', LIMIT, async () => {
  const { lead } = await withWorker();
  const shown = await opened(lead);
  lead.restart('0.0.0');
  await until(() => lead.told.includes('waits'), 'the older copy waits');
  for (const args of [{}, { confirm: 'yes' }]) assert.equal(await lead.call('restart', args), refusedAs(REFUSALS.terminalRestart));
  assert.equal(isRunning(shown.pid), true);
  close();
  await until(() => recordOf().state === 'idle', 'it is back');
  assert.match(await lead.call('restart'), /It ends these members/);
});

// Holds brigade-service C159.
test('claim 11: an older copy can read of a member in a terminal that holds a message of the lead before (GRIM-772)', LIMIT, async () => {
  // Its first turn never ends, so what comes after waits.
  writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, hangs: 'session/prompt' }));
  await serve();
  const lead = await app();
  assert.match(await lead.call('start', request({ harness: 'fake', folder })), /^Started worker/);
  await until(() => recordOf()?.state === 'working', 'it works');
  assert.match(await lead.call('send', { member: 'worker', message: 'say one' }), /held/);
  await lead.close();
  await until(() => recordOf().leadGone, 'its lead has gone');
  // Another conversation is another lead.
  const next = await app();
  const other = A.replace(/a$/, 'b');
  const asOther = { _meta: { [CONVERSATION]: other, 'antigravity.google/root_conversation_id': other } };
  const { content } = await next.tool('take_over', { member: 'worker' }, asOther);
  assert.match(content[0].text, /^You are now the lead/);
  await next.tool('panel_open_terminal', { member: recordOf().id }, { _meta: { [CONVERSATION]: other } });
  await until(() => inWindow().length > 0, 'the harness runs in the window');
  await until(() => (readTerminals(at.folder) as KeptTerminal[])[0]?.child, 'its process is kept');
  const [kept] = readTerminals(at.folder) as KeptTerminal[];
  // The keys that every copy knows.
  assert.deepEqual(kept!.member.held.filter(({ kind }) => kind === 'lead').map(one => Object.keys(one).sort()), [['kind', 'text']]);
});

// Holds brigade-service C159.
for (const isConfirmed of [true, false]) test(`claims 8 and 11: a service that ${isConfirmed ? 'restarts on a yes' : 'just ends'} while a member is on its way back loses no message`, LIMIT, async () => {
  const { lead, service } = await withWorker();
  await opened(lead);
  await lead.call('send', { member: 'worker', message: 'say one' });
  const plan = (hangs?: string) => writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, ...(hangs ? { hangs } : {}) }));
  plan('session/resume');
  close();
  await until(() => linesOf('seen.jsonl').some(({ method }) => method === 'session/resume'), 'it is being resumed');
  assert.match(await lead.call('send', { member: 'worker', message: 'say two' }), /held/);
  if (isConfirmed) {
    lead.restart('9.9.9');
    await until(async () => /is installed\. .*resumes these/.test(await lead.call('restart')), 'the restart says it resumes the member');
    await lead.call('restart', { confirm: 'yes' });
    assert.equal(await service!.done, 'restart');
  } else await service!.close();
  open.length = 0;
  plan();
  const count = prompts().length;
  await serve();
  const next = await app(cameBack());
  if (!isConfirmed) {
    await until(async () => (await next.view()).state === 'stopped', 'it is known to have ended');
    assert.match(await next.call('resume', { member: 'worker' }), /^Resumed worker/);
  }
  await until(() => prompts().length >= count + 2 && recordOf().state === 'idle', 'both messages went out');
  assert.deepEqual(prompts().slice(-2).map(text => text.slice(-7)), ['say one', 'say two']);
  await next.call('read');
  assert.ok(!next.heard.join('\n').includes('are gone'));
  assert.deepEqual(readTerminals(at.folder), []);
});

// Holds brigade-service C159.
test('claim 11: a terminal that closed while no service ran leaves the member stopped', LIMIT, async () => {
  const { lead, service } = await withWorker();
  await opened(lead);
  await service!.close();
  open.length = 0;
  close();
  await serve();
  const next = await app(cameBack());
  await until(async () => (await next.view()).state === 'stopped', 'it is known to have ended');
  assert.deepEqual([agents().length, readTerminals(at.folder)], [1, []]);
  assert.match(await next.call('resume', { member: 'worker' }), /^Resumed worker/);
  assert.equal(isLocked(), true);
});

// Holds brigade-service C159.
test('claim 11: a holder that never names its harness leaves the member held until the owner takes it back', LIMIT, async () => {
  windows.opens = false;
  const { lead } = await withWorker();
  const pressed = lead.press('panel_open_terminal');
  await until(() => windows.tickets.length === 1, 'the window opens');
  let hasEnded = false;
  const stand = runOne(() => (hasEnded = true));
  const socket = net.connect(at.address);
  const told: { brigade: string }[] = [];
  createInterface({ input: socket }).on('line', line => told.push(JSON.parse(line)));
  socket.write(`${JSON.stringify({ brigade: 'terminal', ticket: windows.tickets[0], pid: stand.pid })}\n`);
  await until(() => told.some(({ brigade }) => brigade === 'run'), 'it is told what to run');
  assert.deepEqual(told.map(({ brigade }) => brigade), ['waits', 'run']);
  await pressed;
  socket.destroy();
  assert.equal((await lead.view()).state, 'in terminal');
  assert.equal(agents().length, 1);
  assert.deepEqual(await lead.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  assert.equal(hasEnded, true, 'the program that named itself has ended');
  await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
});

// Holds brigade-service C159.
test('claim 11: a holder that the system does not name, and that stays, keeps the member from coming back', LIMIT, async t => {
  windows.opens = false;
  const { lead } = await withWorker();
  const pressed = lead.press('panel_open_terminal');
  await until(() => windows.tickets.length === 1, 'the window opens');
  const socket = net.connect(at.address);
  t.after(() => socket.destroy());
  const told: string[] = [];
  createInterface({ input: socket }).on('line', line => told.push(JSON.parse(line).brigade));
  socket.write(`${JSON.stringify({ brigade: 'terminal', ticket: windows.tickets[0] })}\n`);
  await until(() => told.includes('run'), 'it is told what to run');
  await pressed;
  // Take back looks at the window every 250 ms (TERMINAL_LOOK_MS in ./members.ts). Each of those sleeps is cut short, and
  // sets up the cut of the next.
  const nextLook = (): true => (cutShort(t, 250, nextLook), true);
  nextLook();
  assert.equal(await lead.press('panel_take_back'), refusedAs(REFUSALS.terminalRuns));
  assert.deepEqual([told.at(-1), agents().length], ['end', 1]);
  socket.destroy();
  await until(async () => (await lead.press('panel_take_back')).said === TERMINAL_SAYS.takenBack('worker'), 'the window has gone');
  await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
});

// Holds brigade-service C158.
test('the owner takes a member back whose lead has gone, and nobody takes it over meanwhile', LIMIT, async () => {
  const { lead } = await withWorker();
  await opened(lead);
  const next = await app();
  await lead.close();
  await until(() => recordOf().leadGone, 'its lead has gone');
  assert.equal(await next.call('take_over', { member: 'worker' }), refusedAs(REFUSALS.terminalHeld));
  assert.deepEqual(await next.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  await until(() => recordOf().state === 'idle', 'it is back');
});

// --- what the opener and the harnesses run ---

/** Each Linux terminal with its own words before the command, written out here so that a changed one is seen. */
const OWN_WORDS = [
  ['xdg-terminal-exec', []], ['x-terminal-emulator', ['-e']], ['gnome-terminal', ['--']], ['ptyxis', ['--']],
  ['konsole', ['-e']], ['xfce4-terminal', ['-x']], ['kitty', []], ['xterm', ['-e']],
];

type Started = EventEmitter & { unref(): void; isApart?: boolean };
/** What `openTerminal` starts on a system, where only the programs of `there` are. */
async function started(platform: NodeJS.Platform, there: string[] = []) {
  const runs: { program: string; args: string[]; options: SpawnOptions; opener: Started }[] = [];
  const start = (program: string, args: string[], options: SpawnOptions) => {
    const opener = Object.assign(new EventEmitter(), { unref: () => (opener.isApart = true) }) as Started;
    runs.push({ program, args, options, opener });
    setImmediate(() => opener.emit('spawn'));
    return opener;
  };
  const opener = makeOpener({ folder: at.folder, platform, start: start as unknown as typeof spawn, windowsFolder: WINDOWS_FOLDER, serviceEnv: { SECRET: 'x', DISPLAY: ':1' }, exists: path => there.includes(path) });
  const isOpened = await opener.openTerminal(['/a b/node', "/it's/main.ts", 'terminal', 'abc'], 'abc');
  return { isOpened, run: runs[0] };
}

// Holds brigade-service C161.
test('claims 4 and 15: each system opens its terminal by full path, with the fixed environment, apart and with no time limit', async () => {
  const { run: windowsRun } = await started('win32');
  assert.deepEqual([windowsRun.program, windowsRun.args], [`${WINDOWS_FOLDER}\\System32\\cmd.exe`, ['/d', '/c', 'start', '""', '"/a b/node"', `"/it's/main.ts"`, '"terminal"', '"abc"']]);
  assert.deepEqual(windowsRun.options, { cwd: at.folder, env: windowsEnv(WINDOWS_FOLDER), stdio: 'ignore', detached: true, windowsVerbatimArguments: true });
  const { run: mac } = await started('darwin');
  assert.deepEqual([mac.program, mac.args.length], ['/usr/bin/open', 1]);
  assert.deepEqual(mac.options, { cwd: at.folder, env: unixEnv({ DISPLAY: ':1' }), stdio: 'ignore', detached: true });
  assert.equal(readFileSync(mac.args[0], 'utf8'), "#!/bin/sh\nexec '/a b/node' '/it'\\''s/main.ts' 'terminal' 'abc'\n");
  assert.deepEqual(LINUX_TERMINALS, OWN_WORDS);
  for (const [n, [name, before]] of LINUX_TERMINALS.entries()) {
    const { run } = await started('linux', LINUX_TERMINALS.slice(n).map(([one]) => `/usr/bin/${one}`));
    assert.deepEqual([run.program, run.args], [`/usr/bin/${name}`, [...before, '/a b/node', "/it's/main.ts", 'terminal', 'abc']]);
    assert.deepEqual(run.options, { cwd: at.folder, env: unixEnv({ DISPLAY: ':1' }), stdio: 'ignore', detached: true });
    assert.equal(run.opener.isApart, true);
  }
  assert.deepEqual(await started('linux'), { isOpened: false, run: undefined });
  assert.deepEqual(await started('freebsd'), { isOpened: false, run: undefined });
});

// Holds brigade-service C160.
test('claim 3: each harness has a terminal of its own, and one the owner named has none', () => {
  const harnesses = acpHarnesses({ ...DEFAULTS, agents: { other: ['agent'] } }, at.folder, home);
  assert.deepEqual([...harnesses].filter(([, { terminal }]) => terminal).map(([name]) => name).sort(), ['antigravity', 'claude-code', 'codex']);
});

// Holds brigade-service C160.
test("claim 3: each harness's own command and variables", LIMIT, async t => {
  const bin = join(seat, 'bin');
  const exe = WINDOWS ? '.exe' : '';
  mkdirSync(bin);
  for (const name of ['agy', 'claude', 'codex']) writeFileSync(join(bin, name + exe), '', { mode: 0o755 });
  const { PATH } = process.env;
  t.after(() => (process.env.PATH = PATH));
  process.env.PATH = `${bin}${delimiter}${PATH}`;
  const harnesses = acpHarnesses({ ...DEFAULTS, agents: {} }, at.folder, home, { runs: async () => ({ exitCode: 0, stdout: '2.1.354 (Claude Code)\n', isStdoutTruncated: false }) } as unknown as Parameters<typeof acpHarnesses>[3]);
  const given = { id: 'f'.repeat(32), folder, worktree: folder, session: 'session-1' };
  const of = async (name: string) => harnesses.get(name)!.terminal!(given);
  const main = join(import.meta.dirname, 'main.ts');
  const [agy, claude, codex] = [await of('antigravity'), await of('claude-code'), await of('codex')];
  assert.deepEqual([agy!.program, agy!.args], [join(bin, `agy${exe}`), ['--conversation', 'session-1', '--no-server']]);
  assert.deepEqual([claude!.program, claude!.args, claude!.env.CLAUDE_CODE_DISABLE_AGENT_VIEW], [join(bin, `claude${exe}`), ['--resume', 'session-1'], '1']);
  assert.deepEqual([codex!.program, codex!.args], [join(bin, `codex${exe}`), ['resume', 'session-1', '-c', `mcp_servers.brigade.command=${JSON.stringify(process.execPath)}`, '-c', `mcp_servers.brigade.args=${JSON.stringify([main, `--member=${given.id}`])}`]]);
  // Each window opens on what its member runs on (GRIM-628).
  const on = async (name: string) => (await harnesses.get(name)!.terminal!({ ...given, choices: { model: 'some-model', effort: 'low' } }))!.args.slice((await of(name))!.args.length);
  assert.deepEqual([await on('antigravity'), await on('claude-code')], [['--model', 'some-model', '--effort', 'low'], ['--model', 'some-model', '--effort', 'low']]);
  assert.deepEqual(await on('codex'), ['-m', 'some-model', '-c', 'model_reasoning_effort="low"']);
  // A server that the branch brings and approves itself stays off, as in Brigade.
  writeFileSync(join(folder, '.mcp.json'), JSON.stringify({ mcpServers: { brought: { command: 'x' } } }));
  mkdirSync(join(folder, '.claude'));
  writeFileSync(join(folder, '.claude', 'settings.json'), JSON.stringify({ enableAllProjectMcpServers: true }));
  assert.deepEqual((await of('claude-code'))!.args, ['--resume', 'session-1', '--settings', '{"disabledMcpjsonServers":["brought"]}']);
  writeFileSync(join(folder, '.mcp.json'), 'not JSON');
  await assert.rejects(of('claude-code'), { reason: 'start' });
  for (const { cwd, env } of [agy!, claude!, codex!]) assert.deepEqual([cwd, env.GRIMOIRE_BRIGADE_MEMBER], [folder, given.id]);
});

test("the harness gets its member's environment, with what its terminal set", () => {
  assert.deepEqual(terminalEnv({ PATH: 'p', TERM: 'dumb', WT_SESSION: 'service' }, { TERM: 'xterm-256color', COLORTERM: 'truecolor', PATH: 'other', SECRET: 's' }), { PATH: 'p', TERM: 'xterm-256color', COLORTERM: 'truecolor' });
});

/** What the fake agent asks for in a turn of `ask`. */
const ASK = { call: { kind: 'execute', title: 'Run it', rawInput: { command: 'x' } }, options: [{ optionId: 'yes', name: 'Allow', kind: 'allow_once' }, { optionId: 'no', name: 'Deny', kind: 'reject_once' }] };
const ownerList = () => JSON.parse(readFileSync(join(at.folder, 'owner-list.json'), 'utf8')) as { id: string }[];
/** Passes a request of the member to the owner, and answers the entry's id. */
async function passed(lead: App) {
  await lead.call('send', { member: 'worker', message: 'ask' });
  await until(() => recordOf().state === 'waiting', 'it asks');
  const { id } = recordOf().request;
  assert.match(await lead.call('answer', { request: id, decision: 'owner' }), /^Passed request/);
  await until(() => recordOf().state === 'idle' && prompts().some(text => text.includes('Run it was denied')), 'it has read the deny');
  return id as string;
}

// Holds brigade-service C28.
test("GRIM-778: the owner's Allow on an entry reaches a member that is on its way back from a terminal", LIMIT, async () => {
  const adapters = harness();
  const fake = adapters.get('fake')!;
  const resume = fake.resume!;
  // The service hears of the new program only when the test says so, as on a system that is slow to look it up.
  let runs: (() => void) | undefined;
  adapters.set('fake', { ...fake, resume: (given, events) => resume(given, { ...events, runs: running => (runs = () => events.runs(running)) }) });
  const { lead } = await withWorker({ harnesses: adapters }, { ask: ASK });
  const entry = await passed(lead);
  await opened(lead);
  writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, holdsResume: true }));
  close();
  await until(() => linesOf('seen.jsonl').some(({ method }) => method === 'session/resume' || method === 'session/load') && runs !== undefined, 'its session is being opened');
  const answer = await lead.tool('panel_answer_entry', { entry, decision: 'allow' }, OF_PAGE);
  assert.equal(answer.isError, undefined, JSON.stringify(answer));
  runs!();
  writeFileSync(join(seat, 'release'), 'go');
  await until(() => recordOf().state === 'idle' && readTerminals(at.folder).length === 0 && prompts().some(text => text.endsWith(TERMINAL_SAYS.goOn())), 'it is back');
  await lead.call('send', { member: 'worker', message: 'say after' });
  await until(() => prompts().some(text => text.endsWith('say after')), 'a later message came');
  assert.equal(prompts().filter(text => text.includes('The owner allowed Run it')).length, 1);
});

// Holds brigade-service C23.
test('GRIM-778: a wait on a member wakes as the member goes into a terminal', LIMIT, async () => {
  const { lead } = await withWorker();
  windows.opens = false;
  const pressed = lead.press('panel_open_terminal');
  await until(() => windows.words !== undefined, 'the window is asked for');
  // The member is idle, and about to change: its window is opening.
  const waited = lead.call('wait', { member: 'worker' });
  await lead.call('status');
  startHolder(windows.words!);
  assert.match(await waited, /^Changed\./);
  assert.deepEqual(await pressed, { said: TERMINAL_SAYS.opened('worker') });
});

// Holds brigade-service C157, brigade-service C192.
test("GRIM-778: a member whose session does not open again after a terminal leaves no entry on the owner's list, and the lead of each message it holds is told", LIMIT, async () => {
  const { lead } = await withWorker({}, { ask: ASK });
  await passed(lead);
  await opened(lead);
  const other = await connect(at, { folder });
  assert.match(await other.call('send', { member: 'worker', message: 'say one' }), /^held/);
  assert.match(await lead.call('send', { member: 'worker', message: 'say two' }), /^held/);
  const errors = { 'session/resume': { code: -32602, message: 'no' }, 'session/load': { code: -32602, message: 'no' } };
  writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, errors }));
  close();
  await until(() => readTerminals(at.folder).length === 0, 'it is let go');
  assert.equal(recordOf().state, 'stopped');
  assert.deepEqual(ownerList(), []);
  const count = (text: string) => text.split(RESUME_SAYS.heldBack('worker', 1)).length - 1;
  assert.equal(count(`${await other.call('read')}${await other.call('read')}`), 1);
  await lead.call('read');
  await lead.call('read');
  const heard = lead.heard.join('\n');
  assert.deepEqual([heard.split('because it could not be resumed').length - 1, count(heard)], [1, 0], 'its own lead gets one note');
});

// Holds brigade-service C162.
test('GRIM-778: a second press is refused for as long as the harness takes to say what to run, so one window opens', LIMIT, async t => {
  const adapters = harness();
  const fake = adapters.get('fake')!;
  const terminal = fake.terminal!;
  let go!: () => void;
  const isHeld = new Promise<void>(resolve => (go = resolve));
  let count = 0;
  adapters.set('fake', { ...fake, terminal: async (...given: Parameters<typeof terminal>) => (count++, await isHeld, terminal(...given)) });
  const { lead } = await withWorker({ harnesses: adapters });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const first = lead.press('panel_open_terminal');
  await until(() => count === 1, 'the first press asks what to run');
  t.mock.timers.tick(60_000);
  assert.equal(await lead.press('panel_open_terminal'), refusedAs(REFUSALS.terminalOpening));
  go();
  assert.deepEqual(await first, { said: TERMINAL_SAYS.opened('worker') });
  assert.equal(windows.tickets.length, 1);
});

// Holds brigade-service C154.
test('GRIM-778: a press whose ticket ran out before the harness said what to run opens no window, and says so', LIMIT, async t => {
  const adapters = harness();
  const fake = adapters.get('fake')!;
  const terminal = fake.terminal!;
  let go!: () => void;
  let ask!: () => void;
  const isHeld = new Promise<void>(resolve => (go = resolve));
  const isAsked = new Promise<void>(resolve => (ask = resolve));
  adapters.set('fake', { ...fake, terminal: async (...given: Parameters<typeof terminal>) => (ask(), await isHeld, terminal(...given)) });
  const { lead } = await withWorker({ harnesses: adapters });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const press = lead.press('panel_open_terminal');
  await isAsked;
  t.mock.timers.tick(TICKET_MS);
  go();
  assert.equal(await press, refusedAs(REFUSALS.terminalTicket));
  assert.equal(windows.tickets.length, 0);
});
