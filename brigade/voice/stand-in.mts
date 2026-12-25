// What the voice server's tests put in place of the mic and the app: a listener that speaks the
// lines of docs/spec/incantation/03-modules.md, and a page that relays as S5.5 says. Every
// heard line is made up. Time is the test's: it runs on mocked timers.

import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { mock } from 'node:test';
import { createInterface } from 'node:readline';
import { loadBrigadeDeps } from '../service/deps.ts';
import { openServer } from './server.ts';

/** Brigade's pinned packages, which the voice server dispatches with and draws its page from, loaded once for every test. */
const deps = await loadBrigadeDeps();

const MUTES = { mute: 'mic-muted', 'mute-end': 'mic-muted', unmute: 'mic-unmuted', 'mute-voice': 'voice-muted', 'unmute-voice': 'voice-unmuted' };

/** Lets everything run that waits for no timer. */
export const settle = async () => {
  for (let i = 0; i < 12; i++) await new Promise(setImmediate);
};
/** Lets `ms` go by. */
export async function pass(ms) {
  await settle();
  for (let left = ms; left > 0; left -= 250) {
    mock.timers.tick(Math.min(left, 250));
    await settle();
  }
}

/** A listener that does only what a test tells it. `asked` is all it was asked, without the waits. `phone` is the pipe its first line gives. */
export function standInListener(phone) {
  const program = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() });
  const queue = [];
  let waiter;
  let isOver = false;
  const write = message => program.stdout.write(`${JSON.stringify(message)}\n`);
  const answer = (id, text) => write({ id, answer: text });
  if (phone) write({ phone });
  const serve = () => {
    if (waiter === undefined || queue.length === 0) return;
    const { text, tag } = queue.shift();
    write({ id: waiter, answer: text, tag });
    waiter = undefined;
  };
  const it = {
    program,
    asked: [],
    /** What an ask is answered, in place of the usual. Undefined gives no answer. */
    answers: {},
    /** Whether it has words that it has not delivered. */
    isHolding: false,
    get isOver() {
      return isOver;
    },
    /** One delivery, by its lines. */
    deliver(...lines) {
      return it.deliverFrom(null, ...lines);
    },
    /** One delivery of a phone's, under its tag as the listener gives it (docs/spec/incantation/03-modules.md). */
    deliverFrom(tag, ...lines) {
      queue.push({ text: `${[...(tag ? [`from ${tag}`] : []), ...lines].join('\n')}\n`, tag });
      serve();
      return settle();
    },
    hears: (text, { plays = 0, mark = '', more = [], from = null } = {}) => it.deliverFrom(from, `Heard${mark}: "${text}"`, 'timing: wait 1500 stt 80', `plays ${plays}`, ...more),
    /** What the joined chat was told, or says (skills/incantation/scripts/holder.mjs). */
    joined(what) {
      write({ joined: what });
      return settle();
    },
    /** The line that was asked for with `end` is over. */
    over(outcome) {
      answer(it.playing, outcome);
      it.playing = undefined;
      return settle();
    },
    end(reason) {
      if (isOver) return settle();
      isOver = true;
      if (waiter !== undefined) answer(waiter, reason === 'stopped' ? 'stopped\n' : `listener error ${reason}\n`);
      write({ ended: reason });
      setImmediate(() => program.emit('close', 0));
      return settle();
    },
    verbs: () => it.asked.map(ask => ask.do),
    lines: () => it.asked.filter(ask => ask.do === 'say').map(ask => ask.text),
    /** The progress lines it was given, each version. */
    progress: () => it.asked.filter(ask => ask.do === 'progress').map(({ text, plain }) => [text, plain]),
  };
  program.kill = () => it.end('gone');
  program.stdin.on('end', () => it.end('stopped'));
  createInterface({ input: program.stdin }).on('line', line => {
    const ask = JSON.parse(line);
    if (isOver) return;
    if (ask.do === 'wait') {
      waiter = ask.id;
      return serve();
    }
    it.asked.push(ask);
    if (Object.hasOwn(it.answers, ask.do)) {
      const given = it.answers[ask.do];
      const text = typeof given === 'function' ? given(ask) : given;
      return void (text !== undefined && answer(ask.id, text));
    }
    if (ask.do === 'stop') {
      answer(ask.id, 'stopped');
      return void it.end('stopped');
    }
    if (ask.do === 'say' && ask.end && !ask.text.startsWith('Voice is off.')) return void (it.playing = ask.id);
    answer(ask.id, { ...MUTES, idle: 'idle', working: it.isHolding ? 'held' : 'working', reload: 'reloaded', preview: 'previewed', progress: 'speaking', say: ask.end ? 'played' : 'speaking' }[ask.do] ?? ask.do);
  });
  return it;
}

const ANTIGRAVITY = { extensions: { 'com.google.antigravity/ui': {} } };
const PAGES = { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } };

/** The marks each app puts on a call. */
export const metaOf = {
  antigravity: {
    model: chat => ({ 'antigravity.google/conversation_id': chat, 'antigravity.google/root_conversation_id': chat }),
    page: chat => ({ 'antigravity.google/conversation_id': chat }),
    helper: (chat, own) => ({ 'antigravity.google/conversation_id': own, 'antigravity.google/root_conversation_id': chat }),
  },
  codex: {
    model: chat => ({ threadId: chat, sessionId: chat, callId: 'c', 'x-codex-turn-metadata': { thread_id: chat, session_id: chat, thread_source: 'user' } }),
    page: chat => ({ threadId: chat, thread_id: chat, progressToken: 1 }),
    helper: (chat, own) => ({ threadId: own, sessionId: chat, 'x-codex-turn-metadata': { thread_id: own, session_id: chat, thread_source: 'subagent', parent_thread_id: chat } }),
  },
};

/** A connection of an app to a voice server, with the listeners that it started. */
export async function connection({ app = 'antigravity', clientName = app === 'codex' ? 'codex-mcp-client' : 'antigravity', isMember = false, capabilities = app === 'codex' ? PAGES : ANTIGRAVITY, guard = 'ok', listen, readMic = () => null, home = join(tmpdir(), 'voice-standin-empty'), applySettings, previewOffVoice, hasRoom, room, failed, opener, setupRun, setupStart, phone } = {}) {
  const listeners = [];
  const state = { guard };
  const start = () => {
    listeners.push(standInListener(phone));
    return listeners.at(-1).program;
  };
  const server = openServer({ deps, isCodex: app === 'codex', isMember, home, listen: listen ?? start, guard: async () => state.guard, readMic, ...(applySettings ? { applySettings } : {}), ...(previewOffVoice ? { previewOffVoice } : {}), ...(hasRoom === undefined ? {} : { hasRoom }), ...(room ? { room } : {}), ...(failed ? { failed } : {}), ...(opener ? { opener } : {}), ...(setupRun ? { setupRun } : {}), ...(setupStart ? { setupStart } : {}) });
  let last = 0;
  // A call the app gave up gets no answer (MCP's cancellation): the app has stopped waiting, and the stand-in hands its own caller {}. Any other call without an answer fails the test.
  const cancelled = new Set();
  const answer = server.answer;
  server.answer = message => {
    if (message?.method === 'notifications/cancelled') cancelled.add(message.params?.requestId);
    return answer(message);
  };
  const ask = async (method, params = {}) => {
    const id = ++last;
    const given = await server.answer({ jsonrpc: '2.0', id, method, params });
    if (!given && !cancelled.has(id)) throw new Error(`${method} got no answer, and the app did not give it up.`);
    const { result, error } = given ?? { result: {} };
    return result ?? { error };
  };
  const call = (name, args, meta) => ask('tools/call', { name, arguments: args, _meta: meta });
  const marks = metaOf[app];
  const text = async answer => {
    const { content, error } = await answer;
    return content ? content[0].text : `error: ${error.message}`;
  };
  await ask('initialize', { capabilities, clientInfo: { name: clientName } });

  const it = {
    server, listeners, state, ask, call, marks, text,
    get listener() {
      return listeners.at(-1);
    },
    /** The model of a chat. Each answers its text. */
    model: chat => ({
      open: () => text(call('open_voice', {}, marks.model(chat))),
      say: (line, after = '', more = {}) => text(call('say', { line, after, ...more }, marks.model(chat))),
      working: (after = '', more = {}) => text(call('voice_control', { act: 'working', after, ...more }, marks.model(chat))),
      act: (act, more = {}) => text(call('voice_control', { act, ...more }, marks.model(chat))),
    }),
    /** A page in a chat, with an id of its own. Each answers what the page gets. */
    async page(chat) {
      const { contents } = await ask('resources/read', { uri: 'ui://incantation/page.html' });
      const key = JSON.parse(/id="page-key">(.*?)</.exec(contents[0].text)[1]);
      const tool = async (name, args = {}) => {
        const { content, structuredContent, isError } = await call(name, { key, ...args }, marks.page(chat));
        return isError ? content[0].text : structuredContent;
      };
      return {
        key,
        start: () => tool('voice_start'),
        next: () => tool('voice_next'),
        sent: (line, how) => tool('voice_sent', { line, how }),
        view: () => tool('voice_view'),
        settings: (args = {}) => tool('voice_settings', args),
        mute: act => tool('voice_mute', { act }),
        stop: () => tool('voice_stop'),
        multiplayer: (args = {}) => tool('voice_multiplayer', args),
        popout: () => tool('voice_popout'),
        setup: (args = {}) => tool('voice_setup', args),
      };
    },
    close: () => server.close(),
  };
  return it;
}

/**
 * A page that hands each line on and always opens the next call. `take` is the app: it answers
 * how it took a line. `lines` is all that the chat got, each with its mark.
 */
export function relay(page, take = async () => 'taken') {
  const it = { lines: [], isClosed: false, ended: undefined, take, close: () => (it.isClosed = true) };
  const handle = async ({ id, text }) => {
    it.lines.push({ id, text });
    const how = await it.take(text, it.lines.length);
    if (!it.isClosed && how) await page.sent(id, how);
  };
  (async () => {
    while (!it.isClosed) {
      const given = await page.next();
      if (it.isClosed) return;
      if (given.line) void handle(given.line);
      else if (given.state === 'over') return void (it.ended = given);
    }
  })();
  return it;
}

/** Voice that is on in a chat, whose first line the model has read. */
export async function voiceOn(options = {}) {
  const chat = options.chat ?? '0a1b2c3d-0000-4000-8000-00000000000a';
  const app = await connection(options);
  const model = app.model(chat);
  await model.open();
  const page = await app.page(chat);
  await page.start();
  const relayed = relay(page, options.take);
  await settle();
  await app.listener.deliver('ready 900 voice made-up');
  const last = () => relayed.lines.at(-1);
  await model.working(last().id);
  app.listener.asked.length = 0;
  return { app, chat, model, page, relayed, listener: app.listener, last };
}

/** A line for the chat, taken apart: its body, its number and its mark. One with a `[room]` part below is none, so no test misses that part. */
export const read = line => /^\[voice(?: [a-z0-9]{6})?\] (.*) · line (\d+)-([a-z0-9]{4})$/.exec(line.text);
/** The bodies of all that the chat got. */
export const bodies = relayed => relayed.lines.map(line => read(line)[1]);
