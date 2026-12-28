// The local web server that signs one page in (ADR 0021),
// on a service of its own and over real connections. The claim numbers are spec 0021's, which Git keeps (docs/spec/README.md).
// A stand-in takes the place of the program that opens the browser, and the last test runs the
// page in a real Chrome.

import { after, afterEach, test } from 'node:test';
import type { AddressInfo } from 'node:net';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULTS } from './names.ts';
import { answeringChrome, chromeTold, comes, until } from './wait.mts';
import { startService } from './service.ts';
import { connect, quickLimits, sidesAt, WINDOWS_FOLDER } from './stand-in.mts';
import { WEB_SAYS } from './words.ts';
import type { Service } from './service.ts';
import type { WebOptions } from './web.ts';
import type { Caller } from './members.ts';
import type { Settings } from './names.ts';
import type { OpenerOptions } from './opener.ts';

const WINDOWS = process.platform === 'win32';
/** The connection was refused or cut, so no answer came. */
const UNCONNECTED = { code: /^ECONN/ };
// Past HANG_MS, so that a wait that hangs fails by its name before the test is ended.
const LIMIT = { timeout: 120000 };
const MINUTE = 60000;
const LEAD = '0b8f2c1e-0000-4000-8000-000000000001';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbw-')));
type Answered = { status: number | undefined; text: string };
/** A start of the opener's program: what it was given, and its child. */
type Opened = { path: string; args: string[]; options: SpawnOptions; child: ChildProcess };
/** What one page's link holds. */
type Link = { port: number; code: string };
const services: Service[] = [];
let places = 0;

afterEach(() => Promise.all(services.splice(0).map(service => service.close())));

after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const EXITS_1: [string, string[]?] = [process.execPath, ['-e', 'process.exit(1)']];

/** A service whose opener is `program`, and the links that one was given. With `answer` null its page is answered by the panel. */
async function serve({ answer = async () => ({}), program = EXITS_1, platform = 'win32', settings = {} }: { answer?: WebOptions['answer'] | null; program?: [string, string[]?]; platform?: string; settings?: Partial<Settings> } = {}) {
  const folder = join(work, String(places++));
  const at = { folder, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-web-${process.pid}-${places}` : join(folder, 's') };
  mkdirSync(folder);
  const opened: Opened[] = [];
  const start = (path: string, args: string[], options: SpawnOptions) => {
    const child = spawn(program[0], program[1] ?? args, options);
    opened.push({ path, args, options, child });
    return child;
  };
  const service = await startService({ place: at, version: '0.0.1', settings: { ...DEFAULTS, ...settings }, web: { platform, start: start as OpenerOptions['start'], windowsFolder: WINDOWS_FOLDER, ...(answer ? { answer } : {}) } });
  services.push(service!);
  const open = (lead = LEAD) => service!.web.open(lead);
  return {
    at, service, opened, open,
    /** Makes a link, and answers its port and its code. */
    async link(lead?: string) {
      assert.equal(await open(lead), 'opened');
      return partsOf(opened.at(-1)!);
    },
  };
}

function partsOf({ args }: { args: string[] }): Link {
  const { port, hash } = new URL(args[0]);
  return { port: Number(port), code: hash.slice(1) };
}

type Asking = { method?: string; headers?: Record<string, string | number | undefined>; body?: string; token?: string };
/** One request, as the page makes it but for what is given. A header that is undefined is left out. Each answer has the headers that every answer has. */
function ask(port: number, path: string, { method = 'POST', headers = {}, body = '{}', token }: Asking = {}) {
  const all = {
    Host: `127.0.0.1:${port}`,
    Origin: `http://127.0.0.1:${port}`,
    'Sec-Fetch-Site': 'same-origin',
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(body),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...headers,
  };
  const given = Object.fromEntries(Object.entries(all).filter(([, value]) => value !== undefined));
  return new Promise<Answered>((done, failed) => {
    const request = http.request({ host: '127.0.0.1', port, method, path, headers: given, setHost: false, agent: false }, async response => {
      let text = '';
      try {
        for await (const part of response.setEncoding('utf8')) text += part;
        const { headers } = response;
        assert.equal(Object.keys(headers).some(name => name.startsWith('access-control-') || name === 'set-cookie'), false);
        assert.deepEqual(
          ['cache-control', 'x-content-type-options', 'referrer-policy', 'x-dns-prefetch-control', 'cross-origin-opener-policy', 'cross-origin-resource-policy'].map(name => headers[name]),
          ['no-store', 'nosniff', 'no-referrer', 'off', 'same-origin', 'same-origin'],
        );
        done({ status: response.statusCode, text });
      } catch (problem) {
        failed(problem);
      }
    });
    request.on('error', failed);
    request.end(body);
  });
}

async function signIn({ port, code }: Link) {
  const { status, text } = await ask(port, '/sign-in', { body: JSON.stringify({ code }) });
  assert.equal(status, 200);
  return JSON.parse(text);
}

async function says(status: number, text: string, asked: Promise<Answered>) {
  const answer = await asked;
  assert.deepEqual([answer.status, answer.text], [status, text]);
}

const takes = (port: number, host = '127.0.0.1') =>
  new Promise<boolean>(done => {
    const socket = net.connect(port, host, () => (socket.destroy(), done(true)));
    socket.on('error', () => done(false));
  });

const closes = (port: number) => until(async () => !(await takes(port)), 'the port is still open');

/** Waits until this process listens on so many network ports. A pipe is none. */
async function listensOn(ports: number) {
  const listening = () => process.getActiveResourcesInfo().filter(kind => kind === 'TCPServerWrap').length;
  await until(() => listening() === ports, `listening on ${ports} port(s)`);
}

/** A connection that sends nothing. `ended` is for its end. */
async function hold(port: number) {
  const socket = net.connect(port, '127.0.0.1');
  const ended = new Promise(done => socket.on('close', done));
  socket.on('error', () => {});
  await new Promise(done => socket.on('connect', done));
  return { socket, ended };
}

/** Waits until the server has this many connections open, and gives its sides of them. */
async function hasOpen(port: number, count: number) {
  await until(() => sidesAt(port).length === count, `${count} connections are open`);
  return sidesAt(port);
}

test('claim 1: the service listens on 127.0.0.1 alone, from a link until no page and no link is left, or its own end', async t => {
  const { service, link, open } = await serve();
  await listensOn(0);

  const first = await link();
  await listensOn(1);
  assert.equal(await takes(first.port), true);
  assert.equal(await takes(first.port, '::1'), false);
  // On macOS no other address of the loopback network exists.
  if (process.platform !== 'darwin') assert.equal(await takes(first.port, '127.0.0.2'), false);
  const { token } = await signIn(first);
  await says(204, '', ask(first.port, '/sign-out', { token }));
  await closes(first.port);

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const unused = await link();
  t.mock.timers.tick(MINUTE - 1);
  assert.equal(await takes(unused.port), true);
  t.mock.timers.tick(1);
  assert.equal(await takes(unused.port), false, 'a link that nobody used');
  t.mock.timers.reset();

  const last = await link();
  await signIn(last);
  // A link that was being made as the service ended is none either.
  const late = open();
  await service!.close();
  assert.equal(await late, 'failed');
  assert.equal(await takes(last.port), false, 'the service ended');
  assert.equal(await open(), 'failed');
  await listensOn(0);
});

test('claim 2: a code signs in one page, once', async () => {
  const { link } = await serve();
  const first = await link();
  for (const body of ['{"code":"wrong"}', '{}', '{"code":["a"]}', 'null', 'no JSON']) await says(401, '', ask(first.port, '/sign-in', { body }));
  const { token, lead } = await signIn(first);
  assert.equal(lead, LEAD);
  assert.match(first.code, /^[\w-]{43}$/);
  assert.match(token, /^[\w-]{43}$/);
  assert.notEqual(token, first.code);
  await says(401, '', ask(first.port, '/sign-in', { body: JSON.stringify({ code: first.code }) }));
  await says(200, '{}', ask(first.port, '/call', { token }));
});

test('claim 2: a new link ends the page before it, its connections and its port, also when all of them are held open', LIMIT, async () => {
  const { link, open, opened } = await serve();
  const before = await link();
  const { token } = await signIn(before);
  // Each request's own connection has to close first, for it counts toward the 32.
  await hasOpen(before.port, 0);
  const held = [];
  for (let i = 0; i < 31; i++) held.push(await hold(before.port));
  await says(200, '{}', ask(before.port, '/call', { token }));
  await hasOpen(before.port, 31);
  held.push(await hold(before.port));
  const sides = await hasOpen(before.port, 32);
  await assert.rejects(ask(before.port, '/call', { token }), UNCONNECTED, 'a 33rd connection is closed');

  const next = await link();
  // By the link itself, and not later for sending nothing.
  assert.equal(sides.filter(({ socket }) => !socket.destroyed).length, 0, 'the new link ended every connection');
  await comes(Promise.all(held.map(({ ended }) => ended)), 'the held connections end');
  assert.notEqual(next.port, before.port);
  assert.equal(await takes(before.port), false);
  await says(401, '', ask(next.port, '/call', { token }));
  await says(401, '', ask(next.port, '/sign-in', { body: JSON.stringify({ code: before.code }) }));
  await signIn(next);

  // Of two links made at once, one is left.
  await Promise.all([open(), open()]);
  await listensOn(1);
  const left = await Promise.all(opened.slice(-2).map(one => takes(partsOf(one).port)));
  assert.equal(left.filter(Boolean).length, 1);
});

// --- several pages at once (brigade-panel C106 and C108) ---

/** The id of another chat. */
const chat = (n: number) => LEAD.replace(/1$/, String(n));
/** Opens a page from a chat and signs it in. `works` asks with its token. */
async function pageOf(link: (lead?: string) => Promise<Link>, lead: string) {
  const made = await link(lead);
  const { token, lead: startsOn } = await signIn(made);
  return { ...made, token, startsOn, works: () => says(200, '{}', ask(made.port, '/call', { token })) };
}
const isGone = async ({ port }: { port: number }) => assert.equal(await takes(port), false, 'its port is closed');

// Holds brigade-panel C106.
test('GRIM-479: two chats each have a page, on its own port, with its own lead and a token that the other refuses', async () => {
  const { link } = await serve();
  const first = await pageOf(link, chat(2));
  const second = await pageOf(link, chat(3));
  assert.notEqual(first.port, second.port);
  assert.deepEqual([first.startsOn, second.startsOn], [chat(2), chat(3)]);
  await first.works();
  await second.works();
  await says(401, '', ask(first.port, '/call', { token: second.token }));
  await says(401, '', ask(second.port, '/call', { token: first.token }));
});

// Holds brigade-panel C106.
test("GRIM-479: a new page opens, signs in and is answered while all the connections of another chat's page are held", LIMIT, async () => {
  const { link } = await serve();
  const before = await link(chat(2));
  const { token } = await signIn(before);
  // The sign-in's own connection has to close first, for it counts toward the 32.
  await hasOpen(before.port, 0);
  const held = [];
  for (let i = 0; i < 32; i++) held.push(await hold(before.port));
  await hasOpen(before.port, 32);
  await assert.rejects(ask(before.port, '/call', { token }), UNCONNECTED, 'the old page is full');
  await (await pageOf(link, chat(3))).works();
  assert.equal(held.filter(({ socket }) => socket.destroyed).length, 0, 'and nothing of the old page was ended for it');
  for (const { socket } of held) socket.destroy();
});

// Holds brigade-panel C106.
test("GRIM-479: a second open from one chat ends that chat's page, its connections and its port, and another chat's page still answers", LIMIT, async () => {
  const { link } = await serve();
  const other = await pageOf(link, chat(2));
  const first = await pageOf(link, chat(3));
  await hasOpen(first.port, 0);
  const silent = await hold(first.port);
  const [side] = await hasOpen(first.port, 1);
  const second = await pageOf(link, chat(3));
  assert.equal(side.socket.destroyed, true, 'the second open ended the connection');
  await comes(silent.ended, 'the held connection ends');
  await isGone(first);
  await second.works();
  await other.works();
  await listensOn(2);
});

// Holds brigade-panel C108.
test('GRIM-479: a ninth page ends the signed-in one that was used longest ago, and a link that waits only when no signed-in page is left', LIMIT, async () => {
  const { link } = await serve();
  const pages = [];
  for (let i = 0; i < 8; i++) pages.push(await pageOf(link, chat(i)));
  // The oldest is used last, so it is not the one that ends.
  await pages[0].works();
  // A request without the right token is no use of the page.
  await says(401, '', ask(pages[1].port, '/call', { token: pages[2].token }));
  const ninth = await pageOf(link, chat(8));
  await isGone(pages[1]);
  const left = [pages[0], ...pages.slice(2), ninth];
  for (const page of left) await page.works();
  await listensOn(8);

  // The link was made before the last use of every page, and still it is not the one that ends.
  const waits = await link(chat(9));
  await isGone(left.shift()!);
  for (const page of left) await page.works();
  await link('waits-too');
  await isGone(left.shift()!);
  for (const page of left) await page.works();
  await signIn(waits);
  // A chat that opens again makes its own room, so no other chat loses its page.
  await link('waits-too');
  for (const page of left) await page.works();
  await listensOn(8);

  const all = await serve();
  const links = [];
  for (let i = 0; i < 9; i++) links.push(await all.link(chat(i)));
  await isGone(links[0]);
  for (const one of links.slice(1)) await signIn(one);
});

// Holds brigade-panel C112.
test('GRIM-567: with 8 pages open a pop-out ends the one used longest ago, and never the page it was pressed on', LIMIT, async () => {
  const callers: Caller[] = [];
  const answer = async (_body: unknown, caller: Caller) => (callers.push(caller), {});
  const { link, service, opened } = await serve({ answer });
  const popper = await pageOf(link, chat(0));
  await popper.works();
  // The page pressed on is now the one used longest ago.
  const pages = [];
  for (let i = 1; i < 8; i++) pages.push(await pageOf(link, chat(i)));
  assert.equal(await service!.web.popOut(callers[0], chat(0)), 'opened');
  await isGone(pages[0]);
  await popper.works();
  for (const page of pages.slice(1)) await page.works();
  await signIn(partsOf(opened.at(-1)!));
  await listensOn(8);
  await service!.close();

  // Also when it is the one page signed in, and links wait.
  const all = await serve({ answer });
  const alone = await pageOf(all.link, chat(0));
  await alone.works();
  const waits = [];
  for (let i = 1; i < 8; i++) waits.push(await all.link(chat(i)));
  assert.equal(await all.service!.web.popOut(callers.at(-1)!, chat(0)), 'opened');
  await isGone(waits[0]);
  await alone.works();
});

test('claim 6: a connection carries one request, so none is left waiting behind an answer that nobody takes', LIMIT, async () => {
  const releases: ((value: any) => void)[] = [];
  const { service, link } = await serve({ answer: () => new Promise(done => releases.push(done)) });
  const { port, code } = await link();
  const { token } = await signIn({ port, code });
  const request = (path: string) => `POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: http://127.0.0.1:${port}\r\nContent-Type: application/json\r\nAuthorization: Bearer ${token}\r\nContent-Length: 2\r\n\r\n{}`;
  const unknown = request('/call').replace('Origin', 'Expect: x\r\nOrigin');
  for (const sent of [request('/call') + request('/call'), request('/call') + request('/sign-out'), unknown]) {
    const { socket, ended } = await hold(port);
    socket.write(sent);
    // Before the first has its answer.
    await comes(ended, 'the connection with a second request ends');
  }
  for (const release of releases) release({});
  await until(() => service!.web.answering() === 0, 'in-flight web answers drained');
  // The second one was not done.
  assert.equal(await takes(port), true);
});

test('S3.3: a request that has not arrived after 10 seconds is cut off', LIMIT, async t => {
  const asked = quickLimits(t, http, 100);
  const { link } = await serve();
  const { port } = await link();
  assert.deepEqual(asked.map(({ headersTimeout, requestTimeout }) => [headersTimeout, requestTimeout]), [[10000, 10000]]);
  const silent = await hold(port);
  const half = ask(port, '/sign-in', { headers: { 'Content-Length': 100 } });
  await comes(Promise.all([silent.ended, assert.rejects(half, UNCONNECTED)]), 'both connections are cut');
});

/** The name and text of every file in a folder. */
const filesIn = (folder: string) =>
  (readdirSync(folder, { recursive: true }) as string[]).filter(name => statSync(join(folder, name)).isFile()).map(name => `${name}\n${readFileSync(join(folder, name), 'utf8')}`).join('\n');

function hasNone(text: string, { port, code }: Link, token = code) {
  for (const secret of [code, token, '127.0.0.1']) assert.equal(text.includes(secret), false, secret);
  assert.doesNotMatch(text, new RegExp(`\\b${port}\\b`));
}

test('claim 3: no code, token, port or address is on the pipe or in a file, over a whole run with failures in it', async () => {
  const answer = async (body: any) => {
    if (body.fails) throw new Error(body.fails);
    return body;
  };
  const { at, opened, link } = await serve({ answer });
  const lead = await connect(at, { folder: work });
  const heard: string[] = [];
  const listen = async () => {
    heard.push(JSON.stringify([await lead.ask('initialize', { clientInfo: { name: 'test' } }), await lead.ask('tools/list'), await lead.call('status')]), filesIn(at.folder));
  };

  await listen();
  const made = await link();
  await listen();
  const { token } = await signIn(made);
  await says(200, '{"a":1}', ask(made.port, '/call', { token, body: '{"a":1}' }));
  await says(500, '', ask(made.port, '/call', { token, body: '{"fails":"why"}' }));
  await listen();
  await says(204, '', ask(made.port, '/sign-out', { token }));
  await listen();

  assert.match(readFileSync(join(at.folder, 'service.log'), 'utf8'), /"what":"page call","error":"Error","message":"why"/, 'the failure is in the log');
  hasNone(heard.join('\n'), made, token);
  assert.equal(opened.length, 1);
  await lead.close();
});

test('claim 3: the opener is explorer.exe by its full path, with the address as its one argument and no shell', async () => {
  const { at, opened, link } = await serve();
  const { port, code } = await link();
  const [{ path, args, options }] = opened;
  assert.equal(path, `${WINDOWS_FOLDER}\\explorer.exe`);
  assert.deepEqual(args, [`http://127.0.0.1:${port}/#${code}`]);
  assert.equal(options.shell ?? false, false);
  assert.equal(options.cwd, at.folder);
  assert.equal(options.timeout, 15000);
});

test('claim 3: an opener that exits 1 or still runs has opened it, one that cannot be started has not, and on a system with no opener no link is made', async () => {
  const opens = 'Opened the Brigade panel in your browser.';
  for (const [program, platform, said, links, ports] of [
    [EXITS_1, 'win32', opens, 1, 1],
    [[process.execPath, ['-e', 'setInterval(() => {}, 1000)']], 'win32', opens, 1, 1],
    // Nobody has that link, so it does not wait.
    [[join(work, 'none.exe')], 'win32', 'The browser could not be opened on this machine.', 1, 0],
    // ADR 0021: macOS and Linux open it too, each through its own opener; another system has none.
    [EXITS_1, 'linux', opens, 1, 1],
    [EXITS_1, 'darwin', opens, 1, 1],
    [EXITS_1, 'freebsd', 'The browser panel cannot be opened on this system: it opens on Windows, macOS and Linux.', 0, 0],
  ] satisfies [[string, string[]?], string, string, number, number][]) {
    const { at, service, opened, open } = await serve({ program, platform });
    assert.deepEqual([WEB_SAYS[await open()], opened.length], [said, links]);
    await listensOn(ports);
    if (program[1]?.[1].startsWith('setInterval')) {
      const { child } = opened[0];
      assert.deepEqual([child.exitCode, child.signalCode], [null, null], 'the opener still runs');
      child.kill();
    }
    if (links > ports) {
      // The problem has the address in it.
      assert.match(readFileSync(join(at.folder, 'service.log'), 'utf8'), /"what":"browser"/);
      hasNone(filesIn(at.folder), partsOf(opened[0]));
    }
    await service!.close();
  }
});

test('claim 4: a request that no page of this server makes is refused with an empty body, with a right token too', async () => {
  let calls = 0;
  const { link } = await serve({ answer: async () => ({ calls: ++calls }) });
  const made = await link();
  const { port } = made;
  const { token } = await signIn(made);
  const large = (length: number) => JSON.stringify({ a: 'a'.repeat(length - 8) });
  for (const [status, path, options] of [
    [403, '/call', { headers: { Host: `localhost:${port}` } }],
    [403, '/call', { headers: { Host: `panel.example:${port}` } }],
    [403, '/call', { headers: { Host: '127.0.0.1' } }],
    [403, '/call', { headers: { Host: `127.0.0.1:${port + 1}` } }],
    [403, '/call', { headers: { Host: undefined } }],
    [403, '/', { method: 'GET', headers: { Host: `localhost:${port}` } }],
    [403, '/call', { headers: { Origin: undefined } }],
    [403, '/call', { headers: { Origin: 'null' } }],
    [403, '/call', { headers: { Origin: `http://localhost:${port}` } }],
    [403, '/call', { headers: { Origin: `http://127.0.0.1:${port + 1}` } }],
    [403, '/call', { headers: { Origin: `https://127.0.0.1:${port}` } }],
    [403, '/call', { headers: { 'Sec-Fetch-Site': 'cross-site' } }],
    [403, '/call', { headers: { 'Sec-Fetch-Site': 'same-site' } }],
    [403, '/sign-in', { headers: { Origin: undefined }, body: JSON.stringify({ code: made.code }) }],
    [403, '/sign-out', { headers: { Origin: undefined } }],
    [415, '/call', { headers: { 'Content-Type': 'text/plain' } }],
    [415, '/call', { headers: { 'Content-Type': undefined } }],
    [413, '/call', { body: large(64 * 1024 + 1) }],
    [413, '/call', { body: large(64 * 1024 + 1), headers: { 'Content-Length': undefined, 'Transfer-Encoding': 'chunked' } }],
    [405, '/call', { method: 'OPTIONS' }],
    [405, '/call', { method: 'GET' }],
    [405, '/', {}],
    [404, '/other', {}],
    [404, '/call?a=1', {}],
    [404, '/favicon.ico', { method: 'GET' }],
  ] satisfies [number, string, Asking][]) {
    const answer = await ask(port, path, { token, ...options });
    assert.deepEqual([answer.status, answer.text], [status, ''], `${path} ${JSON.stringify(options).slice(0, 80)}`);
  }
  for (const headers of [{}, { Authorization: token }, { Authorization: `Bearer ${made.code}` }, { Authorization: 'Bearer ' }] satisfies { Authorization?: string }[]) {
    await says(401, '', ask(port, '/call', { headers }));
  }
  await says(401, '', ask(port, '/sign-out'));
  assert.equal(calls, 0);

  const passed = [
    await ask(port, '/', { method: 'GET', headers: { Origin: undefined, 'Sec-Fetch-Site': 'none', 'Content-Type': undefined } }),
    await ask(port, '/call', { token, body: large(64 * 1024) }),
    // Not every browser sends this header.
    await ask(port, '/call', { token, headers: { 'Sec-Fetch-Site': undefined } }),
  ];
  assert.deepEqual(passed.map(({ status }) => status), [200, 200, 200]);
  assert.equal(calls, 2);
});

test('incantation C168: the panel never listens on the port kept for the Incantation page', async t => {
  const { at, link } = await serve();
  const { listen } = net.Server.prototype;
  // The first number that the system gives is written down as that page's before the panel hears of it.
  let offered: number | undefined;
  t.mock.method(net.Server.prototype, 'listen', function (this: net.Server, port: unknown, ...rest: any[]) {
    if (port === 0 && offered === undefined) {
      this.prependOnceListener('listening', () => {
        offered = (this.address() as AddressInfo).port;
        writeFileSync(join(at.folder, 'page-port.json'), JSON.stringify({ port: offered }));
      });
    }
    return listen.call(this, port as number, ...rest);
  });
  const made = await link();
  assert.ok(offered);
  assert.notEqual(made.port, offered);
  assert.ok((await signIn(made)).token);
});

test('claim 5: a token ends at sign-out, and not by its age', async t => {
  const { link } = await serve();
  const out = await link();
  const first = await signIn(out);
  await says(204, '', ask(out.port, '/sign-out', { token: first.token }));
  await assert.rejects(ask(out.port, '/call', { token: first.token }), UNCONNECTED);

  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const made = await link();
  const { token } = await signIn(made);
  t.mock.timers.tick(24 * 60 * MINUTE);
  await says(200, '{}', ask(made.port, '/call', { token }));
  // The service's own timer is a real one, and its close has to clear it.
  t.mock.timers.reset();
});

test('claim 6: a signed-in page neither keeps the service alive nor holds up a restart', LIMIT, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const idle = await serve({ settings: { idleExitMs: 5 * MINUTE } });
  const made = await idle.link();
  const { token } = await signIn(made);
  t.mock.timers.tick(5 * MINUTE - 1);
  // Its call starts the time over no more than the page itself does.
  await says(200, '{}', ask(made.port, '/call', { token }));
  t.mock.timers.tick(1);
  assert.equal(await comes(idle.service!.done, 'a signed-in page does not keep an idle service alive'), 'idle');
  t.mock.timers.reset();

  const old = await serve();
  await signIn(await old.link());
  const newer = await connect(old.at, { folder: work });
  newer.restart();
  assert.equal(await old.service!.done, 'restart');
});

test('claim 6: a call from the page that is being answered holds up a restart, and is answered whole', LIMIT, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // Longer than a connection takes at once, so a service that ends too early cuts it.
  const long = 'a'.repeat(5 * 1024 * 1024);
  let release: (() => void) | undefined;
  const { at, service, link } = await serve({ answer: () => new Promise(done => (release = () => done({ long }))) });
  const made = await link();
  const { token } = await signIn(made);
  const call = ask(made.port, '/call', { token });
  await until(() => Boolean(release), 'handler received /call');
  let ended: unknown;
  service!.done.then(why => (ended = why));
  const newer = await connect(at, { folder: work });
  newer.restart();
  await until(() => newer.told.at(-1) === 'waits', 'restart reports waiting for in-flight call');
  // However long the call is held, the restart waits for it: the service still answers.
  t.mock.timers.tick(10 * 60_000);
  await newer.tools();
  assert.equal(ended, undefined);
  release!();
  assert.equal(JSON.parse((await call).text).long, long);
  assert.equal(await service!.done, 'restart');
});

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const chrome = CHROMES.find(path => path && existsSync(path));

/** Starts a headless Chrome, driven over its own debugging connection. */
async function startChrome(t: TestContext) {
  // One of its own, for Chrome leaves the file with its port behind.
  const profile = mkdtempSync(join(work, 'profile-'));
  assert.ok(chrome, 'the runner has a Chrome');
  // Chrome gives a tab behind another the lowest priority, and on a busy macOS runner one never answered (GRIM-661).
  const alike = ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'];
  // On a Mac, `--use-mock-keychain` keeps Chrome from waiting on a keychain dialog that nobody sees. That this is what silenced one is not shown (GRIM-694).
  const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--use-mock-keychain', ...alike, '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  // A Chrome that never started sends no exit, and waiting for one would hang the run (GRIM-491).
  await once(child, 'spawn');
  const gone = new Promise(done => child.once('exit', done));
  const end = () => (child.kill('SIGKILL'), comes(gone, 'Chrome has ended'));
  t.after(end);
  const portFile = join(profile, 'DevToolsActivePort');
  let lines: string[] = [];
  // Whole only when the port is digits and the path is the browser's: a file read while Chrome writes it has held a
  // part of that, and the socket below then failed with "Invalid URL" on Windows (GRIM-331).
  const whole = () => /^\d+$/.test(lines[0] ?? '') && /^\/devtools\/browser\/[\w-]+$/.test(lines[1] ?? '');
  // A cold Chrome on a Windows runner has taken more than 30 s to write it. A read that throws
  // finds the file not there yet, and `until` counts that as not yet.
  await until(() => ((lines = readFileSync(portFile, 'utf8').split(/\r?\n/)), whole()), `Chrome wrote its debugging port to ${portFile}`);
  const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await comes(new Promise((done, failed) => ((socket.onopen = done), (socket.onerror = failed))), 'Chrome takes the debugging connection');
  return { tell: chromeTold(socket, t), end };
}

/** A headless Chrome that answers. Gives what opens a tab. */
async function browser(t: TestContext) {
  const { tell } = await answeringChrome(() => startChrome(t), t);
  return async (url: string) => {
    const { targetId } = await tell('Target.createTarget', { url });
    const { sessionId } = await tell('Target.attachToTarget', { targetId, flatten: true });
    // So that the page's crash, its dialog and its last events reach chromeTold.
    await tell('Page.enable', {}, sessionId);
    const run = async (expression: string) => (await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.value;
    return {
      run,
      /**
       * Waits until the page starts with these words, on however many lines. A cold Chrome on a
       * Windows runner once drew nothing in 10 s (GRIM-331).
       */
      async shows(wanted: string) {
        let text = '';
        const read = async () => (text = ((await run('document.getElementById("panel")?.innerText')) ?? '').replace(/\s+/g, ' ').trim()).startsWith(wanted);
        // On a timeout the comparison says what the page showed instead, and what the wait last failed on.
        const late = await until(read, `the page shows ${wanted}`).then(() => '', problem => problem.message);
        assert.equal(text.slice(0, wanted.length), wanted, late && `${late}; it showed: ${text.slice(0, 200)}`);
      },
      /** The addresses of the frames in it that loaded. Chrome keeps one that it refused elsewhere; Debian's Chromium lists it as its error page, which loaded nothing. */
      frames: async () => ((await tell('Page.getFrameTree', {}, sessionId)).frameTree.childFrames ?? []).map(({ frame }: { frame: { url: string } }) => frame.url).filter((url: string) => !url.startsWith('chrome-error:')),
      reload: () => tell('Page.reload', {}, sessionId),
      close: () => tell('Target.closeTarget', { targetId }),
    };
  };
}

// Room for Chrome's start, above LIMIT's, and for a second one where the first gives no answer (GRIM-694): two silences of 95 s, and the slowest pass seen on CI is 8 s.
const IN_CHROME = { timeout: 280_000, skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' };
/** What the panel shows when the lead that asked has no open connection. */
const SIGNED_IN = 'No lead is open';
const ENDED = 'This page has ended. To go on, open the panel again from your lead.';

test('claim 7: in Chrome the page runs no script that is added to it, and a page of another origin can neither frame nor read it', IN_CHROME, async t => {
  const { link, opened } = await serve({ answer: null });
  const openTab = await browser(t);
  const { port } = await link();
  const tab = await openTab(opened.at(-1)!.args[0]);
  await tab.shows(SIGNED_IN);
  const add = "(() => { const added = document.createElement('script'); try { added.append('document.title = 1'); } catch {} document.body.append(added); return document.title; })()";
  assert.equal(await tab.run(add), 'Brigade');

  const page = `http://127.0.0.1:${port}/`;
  const serves = async (body: any) => {
    const server = http.createServer((_request, response) => response.end(body));
    t.after(() => (server.close(), server.closeAllConnections()));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  };
  const plain = await serves('A page of a third origin, which any page may frame.');
  const origin = await serves(`<!doctype html><div id="panel">other</div><iframe src="${page}"></iframe><iframe src="${plain}"></iframe>`);
  const stranger = await openTab(origin);
  await stranger.shows('other');
  assert.equal(await stranger.run(add), '1', 'the control: without the policy it runs');
  await stranger.run("document.readyState === 'complete' || new Promise(done => addEventListener('load', done))");
  assert.deepEqual(await stranger.frames(), [plain]);
  const read = (options: { mode?: string; credentials?: string }) => stranger.run(`fetch('${page}', ${JSON.stringify(options)}).then(answer => answer.text(), problem => problem.name)`);
  assert.deepEqual([await read({}), await read({ mode: 'no-cors' })], ['TypeError', 'TypeError']);
  assert.equal(await tab.run("fetch('/').then(answer => answer.status)"), 200, 'the control: it was there to read');
});

test('claim 5: in Chrome the page signs in, goes on when its tab is loaded again, and ends when it signs out', IN_CHROME, async t => {
  const { link, opened } = await serve({ answer: null });
  const openTab = await browser(t);

  const first = await link();
  const address = opened.at(-1)!.args[0];
  const tab = await openTab(address);
  await tab.shows(SIGNED_IN);
  assert.equal(await tab.run('location.href'), `http://127.0.0.1:${first.port}/`);
  const second = await openTab(address);
  await second.shows(ENDED);
  await second.close();

  await tab.run('document.getElementById("panel").replaceChildren()');
  await tab.reload();
  await tab.shows(SIGNED_IN);
  await tab.run("[...document.querySelectorAll('button')].find(button => button.textContent === 'Sign out').click()");
  await closes(first.port);
  await tab.shows(ENDED);

  const { port } = await link();
  const bare = await openTab(`http://127.0.0.1:${port}/`);
  await bare.shows(ENDED);
});
