// "Open in terminal" (docs/adr/0094): a member's session in a window of the owner's. The claim numbers in the titles are
// those of GRIM-427's spec. brigade-service C154 to C161 name the tests by them.
// The service, the member's agent and the holder are real programs. The window's opener is a stand-in that starts the
// holder with no window, and a stand-in takes the harness's place in it. The last test opens a real window, in CI alone.

import { after, afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { basename, delimiter, join } from 'node:path';
import { createInterface } from 'node:readline';
import { acpAdapter, acpHarnesses } from './acp.ts';
import { DEFAULTS } from './names.ts';
import { LINUX_TERMINALS, makeOpener, pasted, unixEnv, windowsEnv } from './opener.ts';
import { startService } from './service.ts';
import { browser, connect, endNoted, request, WINDOWS_FOLDER, whyOf } from './stand-in.mts';
import type { Running } from './processes.ts';
import { endRecorded, isEnded, runningAs } from './processes.ts';
import { readTerminals, terminalEnv, TICKET_MS } from './terminal.ts';
import { comes, cutShort, HANG_MS, isRunning, shortTmp, until, untilEnded } from './wait.mts';
import { onLines, parse, send } from './wire.ts';
import { freePort } from './free-port.mts';
import { guestThrough, roomOptions } from './phone-kit.mts';
import { guestPressed, NEXT_LINE, PANEL_REFUSALS, REFUSALS, RESUME_SAYS, TERMINAL_SAYS } from './words.ts';
import type { ChildProcess, ExecFileSyncOptionsWithStringEncoding, SpawnOptions } from 'node:child_process';
import type { Place } from './names.ts';
import type { Choices } from './files.ts';
import type { LastTurn, LeftWindow } from './picks.ts';
import type { KeptTerminal } from './terminal.ts';
import type { Args } from './members.ts';
import type { Service, ServiceOptions } from './service.ts';
import type { Hello } from './stand-in.mts';

const LIMIT = { timeout: 120000 };
const WINDOWS = process.platform === 'win32';
const A = '0a1b2c3d-0000-4000-8000-00000000000a';
const CONVERSATION = 'antigravity.google/conversation_id';
const OF_MODEL = { _meta: { [CONVERSATION]: A, 'antigravity.google/root_conversation_id': A } };
const OF_PAGE = { _meta: { [CONVERSATION]: A } };
const UI = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } };
const RESUMES = { loadSession: true, sessionCapabilities: { resume: {} } };
const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbt-')));
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'maintenance.auto=false', ...args], { timeout: HANG_MS, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const refusedAs = (why: string) => `Refused: ${why}.`;

/** The windows of a test: whether one opens, and what the last one was asked to run and said. */
type Windows = { opens: boolean; tickets: string[]; areReal?: boolean; program?: string; choices?: Choices; words?: string[]; holder?: ChildProcess; said?: string };
/** What the fake agent is told of its settings and of its hang. */
type Plan = { ask?: object; errors?: object; offers?: { efforts: Record<string, string[]> }; hangs?: string; stays?: boolean; capabilities?: { loadSession: boolean; sessionCapabilities: { resume: object; close?: object } } };
type Own = NonNullable<Parameters<typeof acpAdapter>[1]>;
type App = Awaited<ReturnType<typeof app>>;
const open: Service[] = [];
const programs = new Set<ChildProcess>();
let at: Place, seat: string, folder: string, home: string, windows: Windows, count = 0;

beforeEach(() => {
  const name = `t${count++}`;
  const upstream = join(work, `${name}-upstream`);
  folder = join(work, name);
  seat = join(work, `${name}-seat`);
  home = join(work, `${name}-home`);
  const data = join(work, `${name}-data`);
  for (const made of [upstream, seat, home, data]) mkdirSync(made);
  git('init', '--quiet', '--bare', '--initial-branch=trunk', join(upstream, 'repo.git'));
  git('clone', '--quiet', join(upstream, 'repo.git'), folder);
  git('-C', folder, 'commit', '--quiet', '--allow-empty', '-m', 'first');
  git('-C', folder, 'push', '--quiet', 'origin', 'HEAD:trunk');
  git('-C', folder, 'remote', 'set-head', 'origin', 'trunk');
  git('-C', folder, 'remote', 'set-url', 'origin', 'https://github.com/owner/repo.git');
  appendFileSync(join(folder, '.git', 'config'), `[url "${upstream.replaceAll('\\', '/')}/"]\n\tinsteadOf = https://github.com/owner/\n`);
  at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-terminal-${process.pid}-${count}` : join(data, 's') };
  windows = { opens: true, tickets: [] };
});
afterEach(async () => {
  await Promise.all(open.splice(0).map(service => service.close()));
  for (const program of programs) program.kill('SIGKILL');
  programs.clear();
  // What a failed test left.
  await endNoted([...linesOf('seen.jsonl'), ...linesOf('terminal.jsonl')]);
});
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

const linesOf = (file: string) => (existsSync(join(seat, file)) ? readFileSync(join(seat, file), 'utf8').split('\n').slice(0, -1).filter(Boolean).map(line => JSON.parse(line)) : []);
const agents = () => linesOf('seen.jsonl').filter(line => line.cwd);
const prompts = () => linesOf('seen.jsonl').filter(({ method }) => method === 'session/prompt').map(({ params }) => params.prompt[0].text);
const inWindow = () => linesOf('terminal.jsonl');
const close = () => writeFileSync(join(seat, 'close'), '');
const recordOf = (name = 'worker') => readdirSync(join(at.folder, 'records')).map(file => { try { return JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8')); } catch { return {}; } }).find(record => record.name === name);
const isLocked = () => /worker\n(?:(?!\n\n)[^])*\nlocked/.test(git('-C', folder, 'worktree', 'list', '--porcelain'));
const temp = () => join(at.folder, 'tmp', recordOf().id);

/** The fake agent as a harness that has a terminal program. It starts at `program` where a test gives one. */
const harness = (own: Own = {}) =>
  new Map([['fake', acpAdapter([process.execPath, join(import.meta.dirname, 'fake-agent-program.mts'), seat], {
    ...own,
    temps: join(at.folder, 'tmp'),
    terminal: ({ session, choices }) => {
      windows.choices = choices;
      return { program: windows.program ?? process.execPath, args: [join(import.meta.dirname, 'fake-terminal.mts'), seat, session] };
    },
  })]]);

/** Starts the holder of a window's command, as the window would, and keeps its ticket. */
function startHolder(words: string[]) {
  const holder = spawn(words[0], words.slice(1), { stdio: ['pipe', 'pipe', 'ignore'] });
  programs.add(holder);
  windows.holder = holder;
  windows.said = '';
  holder.stdout.on('data', (text: Buffer) => (windows.said! += text));
  return holder;
}

/** A service whose windows are the test's, and whose links open in no browser. */
async function serve(options: Partial<ServiceOptions> = {}) {
  const web = browser();
  const start = (program: string, args: string[], given: SpawnOptions): EventEmitter => {
    if (windows.areReal) return spawn(program, args, given);
    if (!program.endsWith('cmd.exe')) return (web.web.start as unknown as typeof start)(program, args, given);
    const opener = Object.assign(new EventEmitter(), { unref() {} });
    const words = args.slice(4).map(word => word.slice(1, -1));
    windows.tickets.push(words[3]);
    windows.words = words;
    setImmediate(() => opener.emit('spawn'));
    if (windows.opens) startHolder(words);
    return opener;
  };
  const service = await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: harness(), home, web: (windows.areReal ? { start } : { ...web.web, start }) as ServiceOptions['web'], ...options });
  open.push(service!);
  return { service, web };
}

/** The lead's app: its model's calls, its page's, and what the owner sees of the member. */
async function app(hello: Hello = {}) {
  const client = await connect(at, { folder, ...hello });
  await client.ask('initialize', UI);
  const tool = (name: string, args: Args, params: typeof OF_MODEL | typeof OF_PAGE) => client.ask('tools/call', { ...params, name, arguments: args });
  const heard: string[] = [];
  const call = async (name: string, args: Args = {}) => {
    const { content } = await tool(name, args, OF_MODEL);
    heard.push(...content.map(({ text }: { text: string }) => text));
    return whyOf(content[0].text) as string;
  };
  const press = async (name: string, member: string = recordOf().id) => {
    const answer = await tool(name, { member }, OF_PAGE);
    return answer.isError ? whyOf(answer.content[0].text) : answer.structuredContent;
  };
  const view = async () => (await call('status')).split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line)).find(({ name }: { name: string }) => name === 'worker');
  return { ...client, tool, call, press, view, heard };
}
/** What the lead's shim says of itself after a restart: the connection it had. */
const cameBack = () => ({ was: recordOf().lead.split(':')[0] });
async function withWorker(options?: Partial<ServiceOptions>, planned: Plan = {}) {
  writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, ...planned }));
  const served = await serve(options);
  const lead = await app();
  assert.match(await lead.call('start', request({ harness: 'fake', folder })), /^Started worker/);
  await until(() => recordOf()?.state === 'idle', 'the member is idle');
  return { ...served, lead };
}
const opened = async (lead: App) => {
  const before = inWindow().length;
  assert.deepEqual(await lead.press('panel_open_terminal'), { said: TERMINAL_SAYS.opened('worker') });
  await until(() => inWindow().length > before, 'the harness runs in the window');
  await until(() => (readTerminals(at.folder) as KeptTerminal[])[0]?.child, 'its process is kept');
  const shown = inWindow().at(-1);
  const child = (readTerminals(at.folder) as KeptTerminal[])[0].child!;
  assert.equal(child.pid, shown.pid, 'what is kept is the harness itself');
  return { ...shown, child };
};
/** Take back ended this very program. Its number alone does not say so: Windows gives it to the next program at once (GRIM-854). */
const hasEnded = async (program: Running) => assert.equal(await isEnded(program), true, `${program.program} has ended`);

// Holds brigade-service C154, brigade-service C156, brigade-service C157, brigade-service C162.
test('claims 1, 7, 8, 9 and 14: the member ends before its session runs in the terminal, is held there, and goes on once it has closed', LIMIT, async () => {
  // An agent that stays when it should end, so a harness that did not wait for its end would run beside it.
  const { lead } = await withWorker({}, { stays: true });
  const before = recordOf();
  const shown = await opened(lead);
  assert.equal(shown.isBeside, false, 'its own program had ended before the harness started');
  assert.deepEqual([shown.words, realpathSync.native(shown.cwd), shown.member], [['session-1'], realpathSync.native(before.worktree), before.id]);
  assert.equal(recordOf().state, 'stopped');
  assert.deepEqual([isLocked(), existsSync(temp())], [true, true], 'it keeps its worktree and its temp folder');
  const view = await lead.view();
  assert.equal(view.state, 'in terminal');
  assert.ok(view.inTerminal);
  for (const held of [(await lead.tool('panel_snapshot', {}, OF_PAGE)).structuredContent, JSON.parse((await lead.call('view')).split('\n').at(-1)!)]) {
    const [{ member, word, group, since }] = held.cards;
    const at_ = Date.parse(view.inTerminal);
    assert.deepEqual([member.inTerminal, member.state, member.isLive, member.acts], [at_, 'in terminal', true, ['take_back']]);
    assert.deepEqual([word, group, since], ['in terminal', 'working', at_], 'its card stays with the working ones');
  }

  for (const tool of ['stop', 'resume', 'interrupt', 'pause', 'take_over']) assert.equal(await lead.call(tool, { member: 'worker' }), refusedAs(REFUSALS.terminalHeld), tool);
  const again = (await lead.tool('panel_open_terminal', { member: before.id }, OF_PAGE)).content[0].text;
  assert.ok(again.startsWith(refusedAs(REFUSALS.terminalHeld)) && again.includes('Take back'), again);
  assert.match(await lead.call('send', { member: 'worker', message: 'say one' }), /^held: the owner has worker open in a terminal/);
  assert.match(await lead.call('send', { member: 'worker', message: 'say two' }), /^held/);
  assert.equal(agents().length, 1);

  const count = prompts().length;
  close();
  await until(() => prompts().length === count + 3, 'the line and both messages went out');
  assert.equal(agents().length, 2);
  assert.ok(agents()[1].at >= linesOf('closed.jsonl')[0].at, 'the harness had ended before the member was resumed');
  const [goOn, one, two] = prompts().slice(count);
  assert.ok(goOn.endsWith(TERMINAL_SAYS.goOn()));
  assert.ok(one.endsWith('say one') && two.endsWith('say two'));
  assert.equal(recordOf().id, before.id);
  await until(() => recordOf().state === 'idle' && readTerminals(at.folder).length === 0, 'it is idle again');
  await lead.call('read');
  // The first note rides with the lead's next answer, whichever that is.
  for (const told of ['The owner opened worker in a terminal', 'worker is back:']) assert.equal(lead.heard.join('\n').split(told).length, 2, `its lead is told once: ${told}`);
});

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
  const shown = await opened(lead);
  await service!.close();
  open.length = 0;
  close();
  await untilEnded(shown.pid);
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
    windows.holder!.stdin!.end();
  }
  close();
  await until(() => prompts().at(-1).endsWith('say later'), 'it is back, with its message');
});

// Holds brigade-panel C208, brigade-panel C210, brigade-panel C211, brigade-panel C212, brigade-panel C216, brigade-panel C217, brigade-panel C219.
test('GRIM-859: the page starts a head chef in a window, which goes on when the service ends', { ...LIMIT, skip: WINDOWS && 'a stand-in for claude would have to be an .exe there. The parts are held in new-lead.test.mts' }, async t => {
  // A member that has ended leaves its folder on the list. The chat that is open is in another one.
  const { service: before } = await withWorker();
  await before!.close();
  open.length = 0;
  const site = join(seat, 'site');
  mkdirSync(site);
  const kept = { PATH: process.env.PATH, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR };
  t.after(() => {
    for (const [name, value] of Object.entries(kept)) value === undefined ? delete process.env[name] : (process.env[name] = value);
  });
  const [bin, config, copy] = ['bin', 'config', 'copy'].map(name => join(seat, name));
  for (const made of [bin, join(config, 'plugins'), join(copy, '.claude-plugin')]) mkdirSync(made, { recursive: true });
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec '${process.execPath}' '${join(import.meta.dirname, 'fake-terminal.mts')}' '${seat}' "$@"\n`, { mode: 0o755 });
  writeFileSync(join(seat, 'seen.jsonl'), '');
  writeFileSync(join(config, '.claude.json'), JSON.stringify({ projects: { [folder]: { hasTrustDialogAccepted: true }, [site]: { hasTrustDialogAccepted: true } } }));
  writeFileSync(join(copy, '.claude-plugin', 'plugin.json'), '{"name":"grimoire","version":"0.0.1"}');
  writeFileSync(join(config, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'grimoire@mephistopheles4': [{ installPath: copy }] } }));
  Object.assign(process.env, { PATH: `${bin}${delimiter}${process.env.PATH}`, CLAUDE_CONFIG_DIR: config });
  const port = await freePort();
  const { service, web } = await serve({ settings: { ...DEFAULTS, phonePort: port }, phone: roomOptions, runs: (async () => ({ exitCode: 0, stdout: '2.1.354 (Claude Code)', stderr: '' })) as unknown as ServiceOptions['runs'], newLeadWait: { windowMs: 60_000 } });
  const chat = await connect(at, { folder: site });
  await chat.ask('initialize', {});
  /** What the mod of a chat in that window is answered. */
  const here = async (session: string, more = {}) => (await chat.ask('tools/call', { _meta: { 'claudecode/toolUseId': 'toolu_plugin_1' }, name: 'status', arguments: { engine: { config, voice: { here: { session, canLead: true, ...more } } } } })).content[0].text;
  assert.equal(await here(A), '{}');
  await service!.web.open('');
  const page = await web.signIn();
  const { folders } = (await page.call('panel_lead_folders')).data;
  assert.deepEqual(folders.map(({ name }: { name: string }) => name), ['site', basename(folder)]);
  const line = 'Get the open pull requests ready';
  assert.deepEqual(await page.call('panel_start_lead', { folder: folders[1].key, line }), { data: { state: 'open' } });
  assert.deepEqual(windows.words!.slice(2), ['terminal', windows.tickets[0], at.folder, at.address], 'nothing of the page is on the command line');
  await until(() => inWindow().length > 0, 'the session runs in the window');
  const [{ pid, words, cwd, member }] = inWindow();
  assert.deepEqual([words[0], words.slice(-4).join(' '), cwd, member], ['--session-id', '--remote-control head chef --name head chef', folder, undefined]);
  const [, session] = words;
  const seen = await page.snapshot();
  assert.deepEqual([seen.startingLead, seen.otherChats.map((one: { chat: string }) => one.chat)], [{ state: 'open', window: 1 }, [A]]);
  // The chat that is there already can't take it, and the new one has it once.
  assert.equal(await here(A, { asks: true }), '{}');
  assert.deepEqual(JSON.parse(await here(session, { asks: true })), { lead: true, args: line });
  assert.equal(await here(session, { asks: true }), '{}');
  const log = readFileSync(join(at.folder, 'service.log'), 'utf8');
  const noted = () => readFileSync(join(at.folder, 'service.log'), 'utf8').split('\n').filter(one => one.includes('panel_start_lead')).map(one => JSON.parse(one)).map(({ at, ...one }) => one);
  assert.deepEqual(noted(), [{ what: 'panel_start_lead' }]);
  for (const text of [line, folder, windows.tickets[0], session]) assert.ok(!log.includes(text), text);
  // A used ticket starts nothing.
  startHolder(windows.words!);
  await until(() => windows.said!.includes(REFUSALS.terminalTicket), 'the second window is refused');
  assert.ok(windows.said!.includes('Open it again from the Brigade page.'));
  windows.holder!.stdin!.end();

  // A phone starts two, and is removed before the second one is asked.
  const { guest, call } = await guestThrough(page, port);
  const byGuest = async () => {
    const before = inWindow().length;
    const [{ key }] = (await call('panel_lead_folders')).data.folders;
    assert.deepEqual(await call('panel_start_lead', { folder: key, line }), { data: { state: 'open' } });
    await until(() => inWindow().length > before, 'its session runs');
    return inWindow().at(-1).words[1];
  };
  assert.deepEqual(JSON.parse(await here(await byGuest(), { asks: true })), { lead: true, args: `${guestPressed(guest)}${line}` });
  const last = await byGuest();
  assert.deepEqual(noted(), [{ what: 'panel_start_lead' }, ...Array(2).fill({ what: 'panel_start_lead', by: 'guest' })]);
  assert.deepEqual((await page.call('panel_room', { remove: (await page.call('panel_room')).data.joined[0].ref })).data.joined, []);
  assert.equal(await here(last, { asks: true }), '{}');

  // One that cannot start, and one that ends at once: its window has no member to speak of.
  for (const [script, says] of [['#!/none', TERMINAL_SAYS.notStarted(false)], ['#!/bin/sh\nexit 3', TERMINAL_SAYS.early(3, false)]]) {
    writeFileSync(join(bin, 'claude'), `${script}\n`);
    assert.deepEqual(await page.call('panel_start_lead', { folder: folders[1].key }), { data: { state: 'open' } });
    await until(() => windows.said!.includes(says), says);
    windows.holder!.stdin!.end();
  }

  const pids = inWindow().map(one => one.pid);
  await service!.close();
  assert.ok(pids.includes(pid) && pids.every(isRunning));
  await until(() => (close(), !pids.some(isRunning)), 'each ends with its window');
  assert.equal(linesOf('closed.jsonl').length, pids.length, 'by the window, and by nobody before');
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
  const { lead, web, service } = await withWorker({ settings: { ...DEFAULTS, phonePort: port }, phone: roomOptions });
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
  await untilEnded(inWindow().at(-1).pid);
  await serve();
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
  await hasEnded(shown.child);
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
  await untilEnded(agents()[1].pid);
});

// Holds brigade-service C154, brigade-service C156, brigade-service C173.
test('claim 1: a window whose holder has gone keeps the member while its harness runs', LIMIT, async () => {
  const { lead } = await withWorker({ harnesses: harness({ remoteMs: 5000 }) });
  const shown = await opened(lead);
  assert.ok(windows.said!.includes(TERMINAL_SAYS.remote), 'the window says where the conversation goes later');
  assert.ok(!linesOf('seen.jsonl').some(({ params }) => params?.prompt?.[0].text === '/remote-control off'), 'the member keeps its entry in the list (GRIM-669)');
  windows.holder!.kill('SIGKILL');
  await untilEnded(windows.holder!.pid);
  if (WINDOWS) {
    // Node has Windows end what a program started along with it, so no harness outlives its holder there.
    await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
    return hasEnded(shown.child);
  }
  assert.equal(await lead.call('resume', { member: 'worker' }), refusedAs(REFUSALS.terminalHeld));
  assert.deepEqual([(await lead.view()).state, isRunning(shown.pid), agents().length], ['in terminal', true, 1]);
  assert.deepEqual(await lead.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  await hasEnded(shown.child);
  await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
});

// Holds brigade-service C157.
test('a harness that cannot be started gives the member back, and the window says why', LIMIT, async () => {
  const { lead } = await withWorker();
  windows.program = join(seat, 'none');
  await lead.press('panel_open_terminal');
  await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
  await until(() => windows.said!.includes(TERMINAL_SAYS.notStarted(true)), 'the window says so');
  windows.holder!.stdin!.end();
  await untilEnded(windows.holder!.pid);
});

// Holds brigade-service C159.
for (const isConfirmed of [false, true]) test(`claims 11 and 12: a service that ${isConfirmed ? 'restarts on a yes' : 'ends'} leaves the terminal open, and the next one holds the member with its messages`, LIMIT, async () => {
  const { lead, service } = await withWorker();
  const shown = await opened(lead);
  await lead.call('send', { member: 'worker', message: 'say later' });
  if (isConfirmed) {
    lead.restart('9.9.9');
    await until(async () => /is installed/.test(await lead.call('restart')), 'the newer copy waits');
    await lead.call('restart', { confirm: 'yes' });
    assert.equal(await service!.done, 'restart');
  } else await service!.close();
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
  await hasEnded(shown.child);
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
  await hasEnded(shown.child);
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
  const shown = await opened(lead);
  await service!.close();
  open.length = 0;
  close();
  await untilEnded(shown.pid);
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
  const stand = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  programs.add(stand);
  await until(async () => typeof (await runningAs(stand.pid!)) === 'object', 'the system names it');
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
  const gone = once(stand, 'exit');
  assert.deepEqual(await lead.press('panel_take_back'), { said: TERMINAL_SAYS.takenBack('worker') });
  await comes(gone, 'the program that named itself has ended');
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
  assert.equal(await lead.press('panel_take_back'), refusedAs(REFUSALS.terminalRuns));
  assert.deepEqual([told.at(-1), agents().length], ['end', 1]);
  socket.destroy();
  await until(async () => (await lead.press('panel_take_back')).said === TERMINAL_SAYS.takenBack('worker'), 'the window has gone');
  await until(() => agents().length === 2 && recordOf().state === 'idle', 'it is back');
});

// On Linux the system names no program in its last moment, which is where a harness is that its holder has just ended.
test('a recorded program that is ending already is known to have ended', LIMIT, async () => {
  for (let n = 0; n < 5; n++) {
    const program = spawn(process.execPath, ['-e', "setInterval(() => {}, 1000); console.log('runs')"], { stdio: ['ignore', 'pipe', 'ignore'], timeout: HANG_MS });
    await once(program.stdout, 'data');
    const recorded = await runningAs(program.pid!) as Running;
    program.kill('SIGKILL');
    assert.equal(await endRecorded(recorded), true);
  }
});

test('GRIM-666: the clean-up after a test ends the program a line names, and no later one with its id', LIMIT, async t => {
  const program = spawn(process.execPath, ['-e', "setInterval(() => {}, 1000); console.log('runs')"], { stdio: ['ignore', 'pipe', 'ignore'], timeout: HANG_MS });
  t.after(() => program.kill('SIGKILL'));
  const ended = once(program, 'exit');
  await once(program.stdout, 'data');
  const { pid, startedAt } = await runningAs(program.pid!) as Running;
  const { mock } = t.mock.method(process, 'kill');
  const killed = () => mock.calls.map(call => call.arguments).filter(([, signal]) => signal === 'SIGKILL');
  // As when the line's own program ended before this one got its id. Off Windows a start is known to the second only.
  await endNoted([{ pid, at: startedAt - (WINDOWS ? 1 : 10_000) }]);
  assert.deepEqual(killed(), []);
  await endNoted([{ pid, at: Date.now() }]);
  assert.deepEqual(killed(), [[pid, 'SIGKILL']]);
  await ended;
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

// Holds brigade-service C155.
test('the pasted command runs as it stands in a shell of this system', () => {
  const command = pasted([process.execPath, '-p', '1 + 1']);
  const shells: [string, string[]][] = WINDOWS ? [['cmd.exe', ['/d', '/s', '/c', `"${command}"`]], ['powershell.exe', ['-NoProfile', '-Command', command]]] : [['/bin/sh', ['-c', command]]];
  for (const [shell, args] of shells) assert.equal(execFileSync(shell, args, { encoding: 'utf8', timeout: HANG_MS, windowsVerbatimArguments: shell === 'cmd.exe' } as ExecFileSyncOptionsWithStringEncoding).trim(), '2', shell);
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

// --- a real window, in CI's window steps alone (.github/workflows/check.yml) ---

const CLOSE_WINDOW = `param([string]$title)
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class W {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static int Close(string title) {
    int closed = 0;
    EnumWindows((h, l) => { var s = new StringBuilder(512); GetWindowText(h, s, 512);
      if (s.ToString().Contains(title) && IsWindowVisible(h) && PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero)) closed++;
      return true; }, IntPtr.Zero);
    return closed; } }
'@
[W]::Close($title)`;

/** Closes the window as its owner would. On macOS a script may not press the button, so Terminal's own hang-up stands for it. */
async function closeWindow() {
  const title = basename(seat);
  if (WINDOWS) {
    const script = join(seat, 'close-window.ps1');
    writeFileSync(script, CLOSE_WINDOW);
    await until(() => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, title], { encoding: 'utf8', timeout: HANG_MS }).trim() === '1', 'the window has its title, and is closed');
  } else if (process.platform === 'darwin') execFileSync('/usr/bin/killall', ['-HUP', 'Terminal'], { timeout: HANG_MS });
  else {
    await until(() => execFileSync('/usr/bin/wmctrl', ['-l'], { encoding: 'utf8', timeout: HANG_MS }).includes(title), 'the window has its title');
    execFileSync('/usr/bin/wmctrl', ['-c', title], { timeout: HANG_MS });
  }
}

// Holds brigade-service C161.
test('claim 16: a real terminal window opens on this system, and the member comes back once it is closed in the middle of a turn', { ...LIMIT, skip: !process.env.GRIMOIRE_TERMINAL_WINDOW && 'it opens a window on the desktop: set GRIMOIRE_TERMINAL_WINDOW=1' }, async () => {
  windows.areReal = true;
  const { lead } = await withWorker();
  const shown = await opened(lead);
  assert.deepEqual([shown.isTty, shown.words, isRunning(agents()[0].pid)], [true, ['session-1'], false]);
  const [{ holder }] = readTerminals(at.folder) as KeptTerminal[];
  const count = prompts().length;
  await closeWindow();
  await untilEnded([shown.pid, holder!.pid], 'the harness and the holder have ended');
  await until(() => prompts().length === count + 1 && recordOf().state === 'idle', 'the member goes on');
  assert.deepEqual([agents().length, readTerminals(at.folder)], [2, []]);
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
  // The clean-up ends only a program that has noted itself, and one left running keeps this file from ending.
  await until(() => inWindow().length > 0, 'the harness runs in the window');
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
