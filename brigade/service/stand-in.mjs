// What the service's tests share: a harness that is none, a checkout a member may
// start from, and a bare connection to the service's pipe.

import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import net from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { accountDigest } from './account.ts';

/** A harness whose members do only what a test tells them, through `members.get(<name>).events`. */
export function standIn() {
  const members = new Map();
  return {
    members,
    /** Set to make the next starts throw it. */
    problem: undefined,
    async start({ id, input, worktree }, events) {
      if (this.problem) throw this.problem;
      mkdirSync(join(worktree, 'src'), { recursive: true });
      const member = { id, input, worktree, events, sent: [], stops: 0, problem: undefined, onStop: () => {} };
      members.set(input.name, member);
      return {
        child: { pid: 2 ** 30, startedAt: 2, program: 'stand-in' },
        send: async message => {
          if (member.problem instanceof Error) throw member.problem;
          if (member.problem) await member.problem;
          member.sent.push(message);
        },
        stop: async () => {
          member.stops++;
          await member.onStop();
        },
      };
    },
  };
}

/**
 * What `startService` takes as its `web` to open links in no browser. `signIn` signs in with the
 * last link, as the page does, and answers what that page can do.
 */
export function browser(platform = 'win32') {
  process.env.SystemRoot ??= 'C:\\Windows';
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
    const call = (tool, inputs = {}) => post('/call', { tool, inputs }, token);
    return { lead, origin, call, snapshot: async inputs => (await call('panel_snapshot', inputs)).data, leave: () => post('/sign-out', {}, token) };
  };
  return { links, signIn, web: { platform, start } };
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
  harness: 'stand-in', name: 'worker', repository: 'owner/repo', issue: 'GRIM-92', model: 'opus', effort: 'low', lead: 'Head Chef', ...fields,
});

/** What Codex sends with a call of the model in a chat. `turn` and `beside` change it: a key set to undefined is not sent. */
export const ofChat = (id, turn = {}, beside = {}) => ({
  _meta: { threadId: id, sessionId: id, callId: 'call-1', 'x-codex-turn-metadata': { thread_id: id, session_id: id, thread_source: 'user', turn_id: 't', ...turn }, ...beside },
});
/** And of a helper agent of that chat, which has a thread of its own. */
export const ofHelper = (id, own) => ofChat(id, { thread_id: own, thread_source: 'subagent', parent_thread_id: id, subagent_kind: 'worker' }, { threadId: own });

/** One connection, as a shim in a session with `env` opens it: a hello, the session's account, then JSON-RPC. With no `env` it gives no account. */
export async function connect({ address }, hello, env = process.env) {
  const socket = net.connect(address);
  const waiting = new Map();
  const told = [];
  let id = 0;
  const welcomed = new Promise((done, failed) => {
    socket.on('error', failed);
    createInterface({ input: socket }).on('line', line => {
      const message = JSON.parse(line);
      if (message.brigade === 'welcome' && env) socket.write(`${JSON.stringify({ brigade: 'account', digest: accountDigest(message.key, env) })}\n`);
      if (message.brigade) {
        told.push(message.brigade);
        return done();
      }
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
    /** What the service said of itself: `welcome`, `waits` or `bye`. */
    told,
    tools: async () => (await ask('tools/list')).tools.map(tool => tool.name),
    /** Gives up on the last call. */
    cancel: () => void socket.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: id } })}\n`),
    /** Asks as a newer shim does. */
    restart: () => void socket.write(`${JSON.stringify({ brigade: 'restart' })}\n`),
    ask,
    /** The tool's text. A refusal's starts with "Refused: ". `params` go beside the tool's name and arguments. */
    call: async (name, args = {}, params = {}) => (await ask('tools/call', { ...params, name, arguments: args })).content[0].text,
    close: () => new Promise(done => (socket.on('close', done), socket.end())),
  };
}
