// What the tests of a member in a terminal share (docs/adr/0094): each test's folders, its service, its windows and its
// lead. ./terminal-programs.test.mts runs them on real programs and a real checkout, ./terminal.test.mts on a stand-in for
// the system's programs and git (./fake-machine.mts), with the window's holder and its harness in the test's own process.
// The opener of a window is a stand-in in both, but for the one test that opens a real one.

import { after, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { acpAdapter } from './acp.ts';
import { fakeMachine } from './fake-machine.mts';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { browser, connect, request, whyOf } from './stand-in.mts';
import { readTerminals } from './terminal.ts';
import { shortTmp, until } from './wait.mts';
import { onLines } from './wire.ts';
import { TERMINAL_SAYS } from './words.ts';
import type { SpawnOptions } from 'node:child_process';
import type { FakeMachine } from './fake-machine.mts';
import type { Choices } from './files.ts';
import type { Args } from './members.ts';
import type { Place } from './names.ts';
import type { Running } from './processes.ts';
import type { Service, ServiceOptions } from './service.ts';
import type { Hello } from './stand-in.mts';
import type { KeptTerminal, ToHolder } from './terminal.ts';

export const LIMIT = { timeout: 120000 };
export const WINDOWS = process.platform === 'win32';
export const A = '0a1b2c3d-0000-4000-8000-00000000000a';
export const CONVERSATION = 'antigravity.google/conversation_id';
export const OF_MODEL = { _meta: { [CONVERSATION]: A, 'antigravity.google/root_conversation_id': A } };
export const OF_PAGE = { _meta: { [CONVERSATION]: A } };
export const UI = { capabilities: { extensions: { 'com.google.antigravity/ui': {} } } };
export const RESUMES = { loadSession: true, sessionCapabilities: { resume: {} } };
export const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbt-')));
export const refusedAs = (why: string) => `Refused: ${why}.`;

/**
 * The windows of a test: whether one opens, and what the last one was asked to run and said. `close` ends the harness in the
 * last one, as its owner would.
 */
type Windows = { opens: boolean; tickets: string[]; areReal?: boolean; program?: string; choices?: Choices; words?: string[]; said?: string; close?: () => void };
/** What the fake agent is told of its settings and of its hang. */
export type Plan = { ask?: object; errors?: object; offers?: { efforts: Record<string, string[]> }; hangs?: string; stays?: boolean; capabilities?: { loadSession: boolean; sessionCapabilities: { resume: object; close?: object } } };
export type Own = NonNullable<Parameters<typeof acpAdapter>[1]>;
export type App = Awaited<ReturnType<typeof app>>;
export const open: Service[] = [];
export let at: Place, seat: string, folder: string, home: string, windows: Windows, count = 0;
/** The stand-in under the members and the windows of the running test, in a file whose tests have one. */
let machine: FakeMachine | undefined;
/** What takes the stand-in's place where the programs are real: the checkout, the holder of a window, its end, and what is left to end after a test. */
type Real = { makeFolder(name: string): void; startHolder(words: string[]): void; close(): void; cleanUp(): Promise<void> };
let real: Real | undefined;
let isSetUp = false;

/**
 * The folders each test of a file has to itself, and the end of its services. Without `programs` its tests run on the stand-in.
 * One file in a process: a second would put its own programs, or the stand-in, under the tests of the first.
 */
export function setUp(programs?: Real) {
  if (isSetUp) throw new Error('two test files of terminal-kit.mts run in one process.\nNEXT: Import each from a file of its own in tests/.');
  isSetUp = true;
  real = programs;
  beforeEach(() => {
    const name = `t${count++}`;
    folder = join(work, name);
    seat = join(work, `${name}-seat`);
    home = join(work, `${name}-home`);
    const data = join(work, `${name}-data`);
    for (const made of [seat, home, data]) mkdirSync(made);
    if (real) real.makeFolder(name);
    else {
      mkdirSync(folder);
      machine = fakeMachine(seat);
    }
    at = { folder: data, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-terminal-${process.pid}-${count}` : join(data, 's') };
    windows = { opens: true, tickets: [] };
  });
  afterEach(async () => {
    await Promise.all(open.splice(0).map(service => service.close()));
    await real?.cleanUp();
  });
  after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
}

export const linesOf = (file: string) => (existsSync(join(seat, file)) ? readFileSync(join(seat, file), 'utf8').split('\n').slice(0, -1).filter(Boolean).map(line => JSON.parse(line)) : []);
export const agents = () => linesOf('seen.jsonl').filter(line => line.cwd);
export const prompts = () => linesOf('seen.jsonl').filter(({ method }) => method === 'session/prompt').map(({ params }) => params.prompt[0].text);
export const inWindow = () => linesOf('terminal.jsonl');
export const close = () => (real ? real.close() : windows.close!());
export const recordOf = (name = 'worker') => readdirSync(join(at.folder, 'records')).map(file => { try { return JSON.parse(readFileSync(join(at.folder, 'records', file), 'utf8')); } catch { return {}; } }).find(record => record.name === name);

/** Whether the member's worktree is locked, on the stand-in. */
export const isLocked = () => machine!.locks.size > 0;
/** Whether a program of the stand-in still runs. An id that is none would count as one that has ended. */
export const isRunning = (pid: number) => {
  assert.ok(Number.isSafeInteger(pid) && pid > 0, `not a program's id: ${pid}`);
  return !machine!.processes.isGone(pid);
};
/** A program of the stand-in that does nothing but run. `ended` hears of its end. */
export const runOne = (ended: () => void) => machine!.add('program', ended);

/** The fake agent as a harness that has a terminal program. It starts at `program` where a test gives one. */
export const harness = (own: Own = {}) =>
  new Map([['fake', acpAdapter([process.execPath, join(import.meta.dirname, 'fake-agent-program.mts'), seat], {
    ...own,
    temps: join(at.folder, 'tmp'),
    terminal: ({ session, choices }) => {
      windows.choices = choices;
      return { program: windows.program ?? process.execPath, args: [join(import.meta.dirname, 'fake-terminal.mts'), seat, session] };
    },
  }, machine)]]);

/**
 * The holder of a window's command in the test's own process, as `runHolder` of ./terminal.ts is in the window: it speaks to
 * the service over its real socket, and runs the harness on the stand-in. Of the window's words it keeps a refusal alone, and of
 * the harness its id alone. What else the window says, how the harness is started, and one that cannot start, are in
 * ./terminal-programs.test.mts.
 */
function holdHere(words: string[]) {
  const socket = net.connect(at.address);
  const holder = machine!.add(words[0], () => {});
  let child: Running | undefined;
  let isKept = false;
  let isOver = false;
  const write = (line: object) => void (socket.destroyed || socket.write(`${JSON.stringify(line)}\n`));
  const over = () => {
    isOver = true;
    socket.end();
    machine!.kill(holder.pid);
  };
  const end = () => child && machine!.kill(child.pid);
  socket.on('error', () => {});
  socket.on('connect', () => write({ brigade: 'terminal', ticket: words[3], pid: holder.pid }));
  socket.on('close', () => {
    if (isOver || isKept) return;
    // Nobody knows of a harness that is not kept, so it does not go on.
    if (child) end();
    else over();
  });
  onLines(socket, line => {
    if (isOver) return;
    const told = JSON.parse(line) as ToHolder;
    if (told.brigade === 'refused') {
      windows.said = told.message;
      over();
    } else if (told.brigade === 'run') {
      child = machine!.add(told.program, () => {
        write({ brigade: 'ended' });
        over();
      });
      windows.close = end;
      appendFileSync(join(seat, 'terminal.jsonl'), `${JSON.stringify({ pid: child.pid })}\n`);
      write({ brigade: 'started', pid: child.pid });
    } else if (told.brigade === 'kept') isKept = true;
    else if (told.brigade === 'end') end();
  });
}

/** Starts the holder of a window's command, as the window would. */
export function startHolder(words: string[]) {
  windows.said = '';
  if (real) real.startHolder(words);
  else holdHere(words);
}

/** A service whose windows are the test's, and whose links open in no browser. */
export async function serve(options: Partial<ServiceOptions> = {}) {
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
  const service = await startService({ place: at, version: '0.0.1', settings: DEFAULTS, harnesses: harness(), home, ...machine, web: (windows.areReal ? { start } : { ...web.web, start }) as ServiceOptions['web'], ...options });
  open.push(service!);
  return { service, web };
}

/** The lead's app: its model's calls, its page's, and what the owner sees of the member. */
export async function app(hello: Hello = {}) {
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
export const cameBack = () => ({ was: recordOf().lead.split(':')[0] });
export async function withWorker(options?: Partial<ServiceOptions>, planned: Plan = {}) {
  writeFileSync(join(seat, 'plan.json'), JSON.stringify({ capabilities: RESUMES, ...planned }));
  const served = await serve(options);
  const lead = await app();
  assert.match(await lead.call('start', request({ harness: 'fake', folder })), /^Started worker/);
  await until(() => recordOf()?.state === 'idle', 'the member is idle');
  return { ...served, lead };
}
export const opened = async (lead: App) => {
  const before = inWindow().length;
  assert.deepEqual(await lead.press('panel_open_terminal'), { said: TERMINAL_SAYS.opened('worker') });
  await until(() => inWindow().length > before, 'the harness runs in the window');
  await until(() => (readTerminals(at.folder) as KeptTerminal[])[0]?.child, 'its process is kept');
  const shown = inWindow().at(-1);
  const child = (readTerminals(at.folder) as KeptTerminal[])[0].child!;
  assert.equal(child.pid, shown.pid, 'what is kept is the harness itself');
  return { ...shown, child };
};
