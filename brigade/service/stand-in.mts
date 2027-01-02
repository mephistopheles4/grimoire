// What the service's tests share: a harness that is none, a checkout a member may
// start from, and a bare connection to the service's pipe.

import { hmacSha256Hex, keyOf, phoneMessage } from '../pane-key.ts';
import { execFileSync } from 'node:child_process';
import { subscribe } from 'node:diagnostics_channel';
import { EventEmitter } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type http from 'node:http';
import type https from 'node:https';
import net from 'node:net';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { createInterface } from 'node:readline';
import { REPO } from '../roster.ts';
import { folderRefusal, originRefusal } from '../start-run.ts';
import { systemFolder } from './opener.ts';
import type { OpenerOptions } from './opener.ts';
import type { Adapter, Events, HarnessStatus, Steered } from './members.ts';
import type { PhoneInput } from './phone-calls.ts';
import type { Place } from './names.ts';
import type { PhoneProvenAct } from '../pane-key.ts';
import { nodePorts, PLATFORM } from './ports.ts';
import { runningAs } from './processes.ts';
import type { Running } from './processes.ts';
import { HANG_MS, comes, until } from './wait.mts';
import { NEXT_LINE, NEXT_UNNAMED } from './words.ts';
import { WORKTREES } from './worktree.ts';
import type { Worktrees } from './worktree.ts';

/** The server's side of one connection. */
export type Side = { socket: net.Socket; address: string | net.AddressInfo | null | undefined; port: number | undefined; from: number | undefined };
/** The server's side of each connection to a server in this process, until it has closed: { socket, address, port, from }. `address` is a pipe's path. */
const sides = new Set<Side>();
subscribe('net.server.socket', ({ socket }: any) => {
  const side: Side = { socket, address: socket.server?.address(), port: socket.localPort, from: socket.remotePort };
  sides.add(side);
  socket.once('close', () => sides.delete(side));
});

/**
 * The first free port that the system gives a server in this test is written to `file` as a kept page's, before the server's
 * own code hears of it. Answers what gives that number.
 */
export function keepsFirstFree(t: TestContext, file: string) {
  const { listen } = net.Server.prototype;
  let offered: number | undefined;
  t.mock.method(net.Server.prototype, 'listen', function (this: net.Server, port: unknown, ...rest: any[]) {
    if (port === 0 && offered === undefined) {
      this.prependOnceListener('listening', () => {
        offered = (this.address() as net.AddressInfo).port;
        writeFileSync(file, JSON.stringify({ port: offered }));
      });
    }
    return listen.call(this, port as number, ...rest);
  });
  return () => offered;
}

/** The server's sides of the connections to this port. A client hears of its connection's end before the server does, so a test that fills a server's room counts these. */
export const sidesAt = (port: number | undefined) => [...sides].filter(side => side.port === port);

/** Connects `client`, made by `open`, to the pipe at `address`, and gives the server's side of it. */
export async function pipeSide<Client>(address: string, open: () => Client) {
  const known = new Set(sides);
  const client = open();
  const side = await until(() => [...sides].find(one => !known.has(one) && one.address === address), 'the server takes the connection');
  return { client, side: side.socket };
}

/** Waits until the server has closed its side of the connection that came from the client port `from`. */
export async function sideClosed(port: number | undefined, from: number | undefined) {
  const side = sidesAt(port).find(one => one.from === from);
  if (side) await comes(new Promise(done => side.socket.once('close', done)), `the server closes the connection from ${from}`);
}

/**
 * Makes the servers that `module` (node:http or node:https) creates in this test run their limits `parts` times as fast,
 * and gives back the options each was asked for. Node keeps these limits on a clock of its own, which no test can mock.
 */
export function quickLimits(t: TestContext, module: typeof http | typeof https, parts: number) {
  const asked: any[] = [];
  const { createServer } = module;
  t.mock.method(module, 'createServer', (options: any, ...more: any[]) => {
    asked.push(options);
    const quick = Object.fromEntries(['handshakeTimeout', 'headersTimeout', 'requestTimeout', 'connectionsCheckingInterval'].filter(name => options[name]).map(name => [name, Math.ceil(options[name] / parts)]));
    return (createServer as (...given: any[]) => unknown).call(module, { ...options, ...quick }, ...more);
  });
  return asked;
}

/** What a refusal says failed. Every refusal says what failed, then its next step on a line of its own
 *  (AGENTS.md, "Every refusal names its way out"): this fails a refusal with no next step, or with the one
 *  for words no table names, and gives back the rest for a test to pin. Other text comes back as it is. */
export function whyOf(text: string): string;
export function whyOf(text: unknown): unknown;
export function whyOf(text: unknown) {
  if (typeof text !== 'string' || !text.startsWith('Refused: ')) return text;
  const at = text.lastIndexOf(NEXT_LINE);
  const next = at < 0 ? '' : text.slice(at + NEXT_LINE.length);
  if (next === '' || next.includes('\n') || next === NEXT_UNNAMED) throw new Error(`a refusal with no next step of its own: ${JSON.stringify(text)}`);
  return text.slice(0, at);
}

/** One member of the stand-in harness: what it was given, what was asked of it, and what a test sets it to do. */
export type FakeMember = {
  id: string; input: Parameters<Adapter['start']>[0]['input']; worktree: string; events: Events; sent: string[]; lines: (string | undefined)[]; steered: [string, string | undefined][]; steerCalls: number;
  steerAs: Steered; steerHold?: Promise<unknown>; status: HarnessStatus; cancels: number; cancelHangs: boolean; stops: number; problem: Error | Promise<unknown> | undefined; onStop: () => unknown;
};

/** A harness whose members do only what a test tells them, through `members.get(<name>).events`. */
export function standIn() {
  const members = new Map<string, FakeMember>();
  return {
    members,
    /** Set to make the next starts throw it. */
    problem: undefined as unknown,
    /** Set to give the next starts a steer and a cancel. */
    midWork: false,
    async start({ id, input, worktree }: Pick<Parameters<Adapter['start']>[0], 'id' | 'input' | 'worktree'>, events: Events) {
      if (this.problem) throw this.problem;
      mkdirSync(join(worktree, 'src'), { recursive: true });
      // `lines` has the first line of each message sent, which names its sender.
      // `steered` has each message steered into a turn, which answers `steerAs` (brigade-service C21).
      // A cancel ends the turn at once, unless `cancelHangs`. `status` is what the harness says of itself (brigade-service C105).
      const member: FakeMember = { id, input, worktree, events, sent: [], lines: [], steered: [], steerCalls: 0, steerAs: 'injected', status: 'unknown', cancels: 0, cancelHangs: false, stops: 0, problem: undefined, onStop: () => {} };
      members.set(input.name, member);
      const midWork = this.midWork
        ? {
            steer: async (message: string, firstLine?: string) => {
              member.steerCalls++;
              // A test holds a steer in flight with `steerHold`, a promise it settles.
              await member.steerHold;
              if (member.steerAs === 'injected') member.steered.push([message, firstLine]);
              return member.steerAs;
            },
            cancel: async () => {
              member.cancels++;
              if (!member.cancelHangs) events.state('idle');
            },
          }
        : {};
      return {
        ...midWork,
        child: { pid: 2 ** 30, startedAt: 2, program: 'stand-in' },
        status: () => member.status,
        send: async (message: string, firstLine?: string) => {
          if (member.problem instanceof Error) throw member.problem;
          if (member.problem) await member.problem;
          member.sent.push(message);
          member.lines.push(firstLine);
        },
        stop: async () => {
          member.stops++;
          await member.onStop();
        },
      };
    },
  };
}

/** Windows' own folder for a service under test: the system's on Windows, and a stand-in elsewhere, where none can be read. */
export const WINDOWS_FOLDER = process.platform === 'win32' ? systemFolder() : 'C:\\Windows';

/**
 * What `startService` takes as its `web` to open links in no browser. `signIn` signs in with the
 * last link, as the page does, and answers what that page can do.
 */
export function browser(platform = 'win32') {
  const links: URL[] = [];
  const start = (_program: string, [address]: string[]) => {
    links.push(new URL(address));
    const opener = new EventEmitter();
    setImmediate(() => opener.emit('spawn'));
    return opener;
  };
  const signIn = async () => {
    const { origin, hash } = links.at(-1)!;
    const post = async (path: string, body: unknown, token?: string) => {
      const answer = await fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      const text = await answer.text();
      return text && JSON.parse(text);
    };
    const { token, lead } = await post('/sign-in', { code: hash.slice(1) });
    // A refusal's next step is checked and cut, as for a tool's text.
    const call = async (tool?: string, inputs: object = {}): Promise<any> => {
      const given = await post('/call', { tool, inputs }, token);
      return typeof given?.refused === 'string' ? { ...given, refused: whyOf(given.refused) } : given;
    };
    return { lead, origin, call, async snapshot(inputs?: object) {
      const given = await call('panel_snapshot', inputs);
      // Its port can stand for another page, and then it answers with no text.
      if (given === '') throw new Error('the page has ended');
      return given.data;
    }, leave: () => post('/sign-out', {}, token), /** Its window closes. */ closes: () => post('/leave', {}, token) };
  };
  return { links, signIn, web: { platform, start: start as unknown as OpenerOptions['start'], windowsFolder: WINDOWS_FOLDER } };
}

/**
 * Ends what still runs of the programs these lines name, each with its `pid` and the time the line was written, `at`.
 * Windows soon gives an ended program's id to another one, which can be of a test that runs beside this one (GRIM-666), so
 * an id is ended only while its program started before the line that names it.
 */
export async function endNoted(lines: Iterable<{ pid?: number; at?: number }>) {
  for (const { pid, at } of lines) {
    if (!pid) continue;
    if (!at) throw new Error(`the line that names program ${pid} has no time, so nothing tells it from a later one`);
    const now = await runningAs(pid);
    // Off Windows the start may be up to two seconds late: see SAME_START_MS in processes.ts.
    if (!((now as Running).startedAt <= at + (process.platform === 'win32' ? 0 : 2000))) continue;
    try {
      process.kill(pid, 'SIGKILL');
    } catch (err) {
      // Windows refuses the call, with EPERM, for a program that is already ending (GRIM-454).
      if (!['ESRCH', 'EPERM'].includes((err as NodeJS.ErrnoException).code!)) throw err;
    }
  }
}

/** A main checkout as files alone, made without git. GIT_BY_FILES reads its origin. */
export function checkoutFiles(folder: string, origin = 'https://github.com/owner/repo.git') {
  mkdirSync(join(folder, '.git'), { recursive: true });
  writeFileSync(join(folder, '.git', 'config'), `[remote "origin"]\n\turl = ${origin}\n`);
  return folder;
}

/** What git answers when it is asked for the origin of a folder, read from the file that `checkoutFiles` wrote. */
async function originRead(folder: string) {
  try {
    const url = /^\turl = (.+)$/m.exec(readFileSync(join(folder, '.git', 'config'), 'utf8'))![1];
    return { exitCode: 0, stdout: `${url}\n`, stderr: '', isStdoutTruncated: false };
  } catch {
    return { exitCode: 128, stdout: '', stderr: 'fatal: not in a git directory', isStdoutTruncated: false };
  }
}

/**
 * The service's own checks of a main checkout, over `checkoutFiles` and with no git. It replaces the two calls that read a
 * folder's origin. The others run real git, so a test that makes, locks or removes a worktree takes `fakeMachine` of
 * ./fake-machine.mts. What git itself reads of a folder is in ./worktree.test.mts and ./acp.test.mts.
 */
export const GIT_BY_FILES: Worktrees = {
  ...WORKTREES,
  originRepository: async folder => {
    const named = /github\.com[/:](.+?)(?:\.git)?$/.exec((await originRead(folder)).stdout.trim())?.[1];
    return named !== undefined && REPO.test(named) ? named : undefined;
  },
  checkoutRefusal: async (folder, repository) =>
    (await folderRefusal(nodePorts(folder, new AbortController().signal), folder, PLATFORM)) ?? originRefusal({ run: () => originRead(folder) }, 'git', folder, repository),
};

/** A main checkout of `owner/repo` in real git, with no commit in it. */
export function checkout(folder: string, origin = 'https://github.com/owner/repo.git') {
  mkdirSync(folder, { recursive: true });
  // Git once exited 1 here and said nothing (GRIM-873). Its trace, which a failure shows, ends with an `exit` line only when
  // git ended by itself: without one, another program ended it.
  const git = (...args: string[]) => execFileSync('git', args, { timeout: HANG_MS, stdio: 'pipe', env: { ...process.env, GIT_TRACE2: '1' } });
  git('init', '--quiet', folder);
  git('-C', folder, 'remote', 'add', 'origin', origin);
  return folder;
}

/** What a test asks a start with. A test may give a wrong value on purpose. */
export type StartFields = { [Name in 'harness' | 'name' | 'repository' | 'issue' | 'model' | 'effort' | 'folder' | 'engine']?: unknown };
/** The fields of a start that passes, with some of them changed. */
export const request = (fields?: StartFields) => ({
  harness: 'stand-in', name: 'worker', repository: 'owner/repo', issue: 'GRIM-92', model: 'opus', effort: 'low', ...fields,
});

/** What Codex sends with a call of the model in a chat. `turn` and `beside` change it: a key set to undefined is not sent. */
export const ofChat = (id: unknown, turn: object = {}, beside: object = {}) => ({
  _meta: { threadId: id, sessionId: id, callId: 'call-1', 'x-codex-turn-metadata': { thread_id: id, session_id: id, thread_source: 'user', turn_id: 't', ...turn }, ...beside },
});
/** And of a helper agent of that chat, which has a thread of its own. */
export const ofHelper = (id: string, own: string) => ofChat(id, { thread_id: own, thread_source: 'subagent', parent_thread_id: id, subagent_kind: 'worker' }, { threadId: own });

/** What a shim's hello says, any of it with a wrong value: a test can send one on purpose. */
export type Hello = { [Name in 'version' | 'folder' | 'member' | 'build' | 'was' | 'again' | 'paneKey' | 'renews' | 'canRenew']?: unknown };

/** One connection, as a shim opens it: a hello, then JSON-RPC. `roots` are the folders its client names when the service asks `roots/list`; with none it answers nothing. */
export async function connect({ address }: Pick<Place, 'address'> & Partial<Place>, hello?: Hello, { check, roots }: { check?: (message: any) => unknown; roots?: string[] } = {}) {
  const socket = net.connect(address);
  const waiting = new Map<number, (answer: any) => void>();
  const told: string[] = [];
  /** The same, whole, as the service sent each. */
  const controls: any[] = [];
  const notified: string[] = [];
  /** Every line the service sent, control lines and answers, in order. */
  const lines: any[] = [];
  let id = 0;
  const welcomed = new Promise<void>((done, failed) => {
    socket.on('error', failed);
    createInterface({ input: socket }).on('line', line => {
      const message = JSON.parse(line);
      lines.push(message);
      if (message.brigade) {
        told.push(message.brigade);
        controls.push(message);
        // A shim's part in a renewal (brigade-service C30), when the test gives one; with none, no answer.
        if (message.brigade === 'check' && check) void Promise.resolve(check(message)).then(ok => ok !== undefined && socket.write(`${JSON.stringify({ brigade: 'checked', ok })}\n`));
        return done();
      }
      if (message.id === undefined && message.method) return void notified.push(message.method);
      if (message.method === 'roots/list') return void (roots && socket.write(`${JSON.stringify({ jsonrpc: '2.0', id: message.id, result: { roots: roots.map(uri => ({ uri })) } })}\n`));
      waiting.get(message.id)!(message.result ?? message);
    });
  });
  socket.write(`${JSON.stringify({ brigade: 'hello', version: '0.0.1', ...hello })}\n`);
  await welcomed;
  const ask = (method: string, params: object = {}) =>
    new Promise<any>(done => {
      waiting.set(++id, done);
      socket.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  return {
    /** What the service said of itself: `welcome`, `waits` or `bye`, and the renewal's `renew` and `check`. */
    told,
    lines,
    controls,
    /** The notifications the service sent, by method. */
    notified,
    tools: async () => (await ask('tools/list')).tools.map((tool: { name: string }): string => tool.name),
    /** Gives up on the last call. */
    cancel: () => void socket.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } })}\n`),
    /** What a shim says of its client, as after the service restarted. */
    client: (line: object) => void socket.write(`${JSON.stringify({ brigade: 'client', ...line })}\n`),
    /** Asks as a newer shim does, with the version it says when one is given. */
    restart: (version?: string) => void socket.write(`${JSON.stringify({ brigade: 'restart', ...(version ? { version } : {}) })}\n`),
    ask,
    /** The tool's text. A refusal's starts with "Refused: ", and its next step is checked and cut (whyOf). `params` go beside the tool's name and arguments; without any, a call with the mod's own input has the mark that Claude puts on a mod's. */
    call: async (name: string, args: object = {}, params: object = 'engine' in args ? { _meta: { 'claudecode/toolUseId': 'toolu_plugin_1' } } : {}): Promise<string> => whyOf((await ask('tools/call', { ...params, name, arguments: args })).content[0].text as string),
    /** Resolves once the connection is closed, also when the service closed it first. */
    close: () => new Promise<unknown>(done => (socket.closed ? done(undefined) : socket.on('close', done), socket.end())),
  };
}

/** Tells the service of an Antigravity chat, as the hook in that chat does (./hook-burn.ts). */
export async function seenByHook(at: Pick<Place, 'address'>, chat: { [Name in 'conversation' | 'folder' | 'line' | 'transcript']?: unknown }) {
  const hook = await connect(at);
  hook.client({ brigade: 'chat_seen', ...chat });
  await until(() => hook.told.includes('ok'), 'the service answers the hook');
  await hook.close();
}

/** The calls of a session's mod for phone access: it asks for the pane's key once, and signs each act that needs its proof. */
export async function modOf(who: Awaited<ReturnType<typeof connect>>, config: string) {
  const pane = async (given: object) => JSON.parse(await who.call('status', { engine: { config, pane: given } }));
  const { key } = await pane({ key: true });
  const proofOf = async (act: PhoneProvenAct) => {
    const { phoneNonce: nonce } = await pane({ waiting: true });
    return { nonce, mac: hmacSha256Hex(keyOf(key)!, phoneMessage(nonce, act)) };
  };
  const send = async (phone: PhoneInput) => JSON.parse(await who.call('status', { engine: { config, phone } }));
  const mod = async (phone: PhoneInput) => {
    const act = (['on', 'link', 'renew', 'erase'] as const).find(one => phone[one]);
    return send(act ? { ...phone, proof: await proofOf(act) } : phone);
  };
  return Object.assign(mod, { send, proofOf });
}

/**
 * Incantation's listener for a home folder, as its end of the voice room's link (GRIM-623): it lets a chat in under its
 * name, or answers `invite` in place of that, and answers nothing else until a test tells it to. `greets` false is one too old to know the link.
 */
export async function voiceListener(home: string, { invite = undefined, greets = { type: 'room', version: 3 } }: { invite?: string; greets?: { type: string; [more: string]: unknown } | false } = {}) {
  const token = randomBytes(32).toString('hex');
  const run = join(home, '.grimoire', 'incantation', 'run');
  mkdirSync(run, { recursive: true });
  let link: net.Socket;
  /** Each chat's own link, by the name in its invite. */
  const links = new Map<string, net.Socket>();
  const write = (to: net.Socket, message: object) => to.write(`${JSON.stringify(message)}\n`);
  const listener = {
    token,
    first: undefined as string | undefined,
    /** The service's end of the newest link is closed. */
    isClosed: false,
    /** Answers an invite in place of the usual word. */
    onInvite: undefined as ((message: { id: string }) => void) | undefined,
    /** Every message of the service, in order. */
    got: [] as any[],
    /** To the chat of this name, or else on the newest link. */
    tell: (message: object, name?: string) => write(links.get(name ?? '') ?? link, message),
    answer: (id: unknown, word: string, name?: string) => listener.tell({ type: 'answer', id, word }, name),
    drop: (name?: string) => (links.get(name ?? '') ?? link).destroy(),
    close: () => new Promise<unknown>(done => (server.close(done), links.forEach(one => one.destroy()), link?.destroy())),
  };
  const server = net.createServer(socket => {
    link = socket;
    listener.isClosed = false;
    socket.on('close', () => link === socket && (listener.isClosed = true));
    socket.on('error', () => {});
    let isGreeted = false;
    createInterface({ input: socket }).on('line', line => {
      if (!isGreeted) {
        isGreeted = true;
        listener.first = line;
        if (greets === false) return void socket.end();
        return void write(socket, greets);
      }
      const message = JSON.parse(line);
      listener.got.push(message);
      if (message.type !== 'invite') return;
      links.set(message.name, socket);
      if (listener.onInvite) return listener.onInvite(message);
      write(socket, { type: 'answer', id: message.id, word: invite ?? `in ${message.name ?? 'Preston'}` });
    }).on('error', () => {});
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  writeFileSync(join(run, 'listen.json'), JSON.stringify({ port: (server.address() as net.AddressInfo).port, token }));
  return listener;
}
