// What the service's tests share: a harness that is none, a checkout a member may
// start from, and a bare connection to the service's pipe.

import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { systemFolder } from './opener.ts';
import { NEXT_LINE, NEXT_UNNAMED } from './words.ts';

/** What a refusal says failed. Every refusal says what failed, then its next step on a line of its own
 *  (AGENTS.md, "Every refusal names its way out"): this fails a refusal with no next step, or with the one
 *  for words no table names, and gives back the rest for a test to pin. Other text comes back as it is. */
export function whyOf(text) {
  if (typeof text !== 'string' || !text.startsWith('Refused: ')) return text;
  const at = text.lastIndexOf(NEXT_LINE);
  const next = at < 0 ? '' : text.slice(at + NEXT_LINE.length);
  if (next === '' || next.includes('\n') || next === NEXT_UNNAMED) throw new Error(`a refusal with no next step of its own: ${JSON.stringify(text)}`);
  return text.slice(0, at);
}

/** A harness whose members do only what a test tells them, through `members.get(<name>).events`. */
export function standIn() {
  const members = new Map();
  return {
    members,
    /** Set to make the next starts throw it. */
    problem: undefined,
    /** Set to give the next starts a steer and a cancel. */
    midWork: false,
    async start({ id, input, worktree }, events) {
      if (this.problem) throw this.problem;
      mkdirSync(join(worktree, 'src'), { recursive: true });
      // `lines` has the first line of each message sent, which names its sender.
      // `steered` has each message steered into a turn, which answers `steerAs` (brigade-service C21).
      // A cancel ends the turn at once, unless `cancelHangs`. `status` is what the harness says of itself (brigade-service C105).
      const member = { id, input, worktree, events, sent: [], lines: [], steered: [], steerCalls: 0, steerAs: 'injected', status: 'unknown', cancels: 0, cancelHangs: false, stops: 0, problem: undefined, onStop: () => {} };
      members.set(input.name, member);
      const midWork = this.midWork
        ? {
            steer: async (message, firstLine) => {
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
        send: async (message, firstLine) => {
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
  const links = [];
  const start = (_program, [address]) => {
    links.push(new URL(address));
    const opener = new EventEmitter();
    setImmediate(() => opener.emit('spawn'));
    return opener;
  };
  const signIn = async () => {
    const { origin, hash } = links.at(-1);
    const post = async (path, body, token) => {
      const answer = await fetch(origin + path, { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      const text = await answer.text();
      return text && JSON.parse(text);
    };
    const { token, lead } = await post('/sign-in', { code: hash.slice(1) });
    // A refusal's next step is checked and cut, as for a tool's text.
    const call = async (tool, inputs = {}) => {
      const given = await post('/call', { tool, inputs }, token);
      return typeof given?.refused === 'string' ? { ...given, refused: whyOf(given.refused) } : given;
    };
    return { lead, origin, call, snapshot: async inputs => (await call('panel_snapshot', inputs)).data, leave: () => post('/sign-out', {}, token) };
  };
  return { links, signIn, web: { platform, start, windowsFolder: WINDOWS_FOLDER } };
}

/** A main checkout of `owner/repo`, with no commit in it. */
export function checkout(folder, origin = 'https://github.com/owner/repo.git') {
  mkdirSync(folder, { recursive: true });
  execFileSync('git', ['init', '--quiet', folder]);
  execFileSync('git', ['-C', folder, 'remote', 'add', 'origin', origin]);
  return folder;
}

/** The fields of a start that passes, with some of them changed. */
export const request = fields => ({
  harness: 'stand-in', name: 'worker', repository: 'owner/repo', issue: 'GRIM-92', model: 'opus', effort: 'low', ...fields,
});

/** What Codex sends with a call of the model in a chat. `turn` and `beside` change it: a key set to undefined is not sent. */
export const ofChat = (id, turn = {}, beside = {}) => ({
  _meta: { threadId: id, sessionId: id, callId: 'call-1', 'x-codex-turn-metadata': { thread_id: id, session_id: id, thread_source: 'user', turn_id: 't', ...turn }, ...beside },
});
/** And of a helper agent of that chat, which has a thread of its own. */
export const ofHelper = (id, own) => ofChat(id, { thread_id: own, thread_source: 'subagent', parent_thread_id: id, subagent_kind: 'worker' }, { threadId: own });

/** One connection, as a shim opens it: a hello, then JSON-RPC. `roots` are the folders its client names when the service asks `roots/list`; with none it answers nothing. */
export async function connect({ address }, hello, { check, roots } = {}) {
  const socket = net.connect(address);
  const waiting = new Map();
  const told = [];
  /** The same, whole, as the service sent each. */
  const controls = [];
  const notified = [];
  /** Every line the service sent, control lines and answers, in order. */
  const lines = [];
  let id = 0;
  const welcomed = new Promise((done, failed) => {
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
      waiting.get(message.id)(message.result ?? message);
    });
  });
  socket.write(`${JSON.stringify({ brigade: 'hello', version: '0.0.1', ...hello })}\n`);
  await welcomed;
  const ask = (method, params = {}) =>
    new Promise(done => {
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
    tools: async () => (await ask('tools/list')).tools.map(tool => tool.name),
    /** Gives up on the last call. */
    cancel: () => void socket.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } })}\n`),
    /** Asks as a newer shim does. */
    restart: () => void socket.write(`${JSON.stringify({ brigade: 'restart' })}\n`),
    ask,
    /** The tool's text. A refusal's starts with "Refused: ", and its next step is checked and cut (whyOf). `params` go beside the tool's name and arguments. */
    call: async (name, args = {}, params = {}) => whyOf((await ask('tools/call', { ...params, name, arguments: args })).content[0].text),
    close: () => new Promise(done => (socket.on('close', done), socket.end())),
  };
}
