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
import { PORT_FILES } from '../voice/page-port.ts';
import { DEFAULTS } from './names.ts';
import { answeringChrome, chromeTold, comes, until } from './wait.mts';
import { freePort } from './free-port.mts';
import { startService } from './service.ts';
import { connect, keepsFirstFree, quickLimits, sidesAt, WINDOWS_FOLDER } from './stand-in.mts';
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
/** The page of each call that a stand-in answered, the newest last. */
const callers: object[] = [];
let places = 0;

afterEach(() => Promise.all(services.splice(0).map(service => service.close())));

after(() => {
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const EXITS_1: [string, string[]?] = [process.execPath, ['-e', 'process.exit(1)']];

/** A service whose opener is `program`, and the links that one was given. With `answer` null its page is answered by the panel. */
async function serve({ answer = async (_body: unknown, caller: object) => (callers.push(caller), {}), program = EXITS_1, platform = 'win32', settings = {} }: { answer?: WebOptions['answer'] | null; program?: [string, string[]?]; platform?: string; settings?: Partial<Settings> } = {}) {
  const folder = join(work, String(places++));
  const at = { folder, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-web-${process.pid}-${places}` : join(folder, 's') };
  mkdirSync(folder);
  const kept = await freePort();
  writeFileSync(join(folder, 'brigade-port.json'), JSON.stringify({ port: kept }));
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
    at, service, opened, open, kept,
    /** The same in the Browser pane, whose link goes to the asker. */
    async pane(lead = LEAD) {
      let given = '';
      assert.equal(await service!.web.open(lead, link => void (given = link)), 'opened');
      return partsOf({ args: [given] });
    },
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

test('claim 2: a port takes 32 connections, and a new link of the same chat still ends the page before it', LIMIT, async () => {
  const { pane, link, open, opened } = await serve();
  const before = await pane();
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
  assert.equal(await takes(before.port), false);
  await says(401, '', ask(next.port, '/call', { token }));
  await says(401, '', ask(next.port, '/sign-in', { body: JSON.stringify({ code: before.code }) }));
  await signIn(next);

  // Of two links made at once, one is left.
  await Promise.all([open(), open()]);
  await listensOn(1);
  const [first, second] = opened.slice(-2).map(partsOf);
  await says(401, '', ask(first.port, '/sign-in', { body: JSON.stringify({ code: first.code }) }));
  await signIn(second);
});

// --- several pages at once (brigade-panel C106 and C108) ---

/** The id of another chat. */
const chat = (n: number) => LEAD.replace(/1$/, String(n));
type Page = Link & { token: string; startsOn: string; works(): Promise<void> };
/** Opens a page from a chat and signs it in. `works` asks with its token. */
async function pageOf(link: (lead?: string) => Promise<Link>, lead: string): Promise<Page> {
  const made = await link(lead);
  const { token, lead: startsOn } = await signIn(made);
  return { ...made, token, startsOn, works: () => says(200, '{}', ask(made.port, '/call', { token })) };
}
/** Its token gets nothing, also when its port has closed. */
async function hasEnded({ port, token }: Page) {
  const status = await ask(port, '/call', { token }).then(answer => answer.status, problem => (problem.code === 'ECONNREFUSED' ? 401 : problem));
  assert.equal(status, 401, 'the page has ended');
}
const leave = ({ port, token }: { port: number; token: string }) => says(204, '', ask(port, '/leave', { token }));

// Holds brigade-panel C106.
test('GRIM-850: two chats each have a page on the kept port, with its own lead, and a new link of one ends its page alone', LIMIT, async () => {
  const { link, kept, service } = await serve();
  const other = await pageOf(link, chat(2));
  const first = await pageOf(link, chat(3));
  assert.deepEqual([other.port, first.port], [kept, kept]);
  assert.deepEqual([other.startsOn, first.startsOn], [chat(2), chat(3)]);
  await other.works();
  await first.works();
  assert.notEqual(callers.at(-1), callers.at(-2), 'each token is of its own page');
  const second = await pageOf(link, chat(3));
  await hasEnded(first);
  await second.works();
  await other.works();
  await says(204, '', ask(kept, '/sign-out', { token: second.token }));
  await other.works();
  await says(204, '', ask(kept, '/sign-out', { token: other.token }));
  await closes(kept);
  assert.equal(service!.web.isOpen(), false);
});

// Holds brigade-panel C106.
test('GRIM-850: a page left alone on the kept port gives way to the next link of its chat with no moment in which the port is closed', LIMIT, async () => {
  let release: (() => void) | undefined;
  const { link, kept } = await serve({ answer: () => new Promise(done => (release = () => done({}))) });
  const first = await pageOf(link, chat(2));
  const held = assert.rejects(ask(kept, '/call', { token: first.token }), UNCONNECTED);
  // Not its connection alone: a call that the server reads after the page has ended gets a refusal.
  await until(async () => release !== undefined, 'the call is held');
  const waits = await hold(kept);
  const second = await link(chat(2));
  await comes(held, 'the call of the page that ended is cut');
  assert.equal(waits.socket.destroyed, false, 'the server is the same one');
  await signIn(second);
  waits.socket.destroy();
  release?.();
});

// Holds brigade-panel C106.
test("GRIM-479: a new page opens, signs in and is answered while all the connections of another port's page are held", LIMIT, async () => {
  const { link, pane } = await serve();
  for (const [before, open] of [[await pane(chat(2)), link], [await link(chat(3)), pane]] as const) {
    const { token } = await signIn(before);
    // The sign-in's own connection has to close first, for it counts toward the 32.
    await hasOpen(before.port, 0);
    const held = [];
    for (let i = 0; i < 32; i++) held.push(await hold(before.port));
    await hasOpen(before.port, 32);
    await assert.rejects(ask(before.port, '/call', { token }), UNCONNECTED, 'the old page is full');
    await (await pageOf(open, chat(4))).works();
    assert.equal(held.filter(({ socket }) => socket.destroyed).length, 0, 'and nothing of the old page was ended for it');
    for (const { socket } of held) socket.destroy();
    await hasOpen(before.port, 0);
  }
});

// Holds brigade-panel C108.
test('GRIM-479: a ninth page ends the signed-in one that was used longest ago, and a link that waits only when no signed-in page is left', LIMIT, async () => {
  const { link } = await serve();
  const pages = [];
  for (let i = 0; i < 8; i++) pages.push(await pageOf(link, chat(i)));
  // The oldest is used last, so it is not the one that ends.
  await pages[0].works();
  // A request without the right token is no use of the page.
  await says(401, '', ask(pages[1].port, '/call', { token: pages[7].token }));
  const ninth = await pageOf(link, chat(8));
  await hasEnded(pages[1]);
  const left = [pages[0], ...pages.slice(2), ninth];
  for (const page of left) await page.works();

  // The link was made before the last use of every page, and still it is not the one that ends.
  const waits = await link(chat(9));
  await hasEnded(left.shift()!);
  for (const page of left) await page.works();
  await link('waits-too');
  await hasEnded(left.shift()!);
  for (const page of left) await page.works();
  await signIn(waits);
  // A chat that opens again makes its own room, so no other chat loses its page.
  await link('waits-too');
  for (const page of left) await page.works();

  const all = await serve();
  const links = [];
  for (let i = 0; i < 9; i++) links.push(await all.link(chat(i)));
  await says(401, '', ask(links[0].port, '/sign-in', { body: JSON.stringify({ code: links[0].code }) }));
  for (const one of links.slice(1)) await signIn(one);
});

// Holds brigade-panel C112.
test('GRIM-567: with 8 pages open a pop-out ends the one used longest ago, and never the page it was pressed on', LIMIT, async () => {
  const { link, pane, service, opened, kept } = await serve();
  const popper = await pageOf(pane, chat(0));
  assert.notEqual(popper.port, kept, 'the Browser pane has a port of its own');
  await popper.works();
  const pressed = callers.at(-1)!;
  // The page pressed on is now the one used longest ago.
  const pages = [];
  for (let i = 1; i < 8; i++) pages.push(await pageOf(link, chat(i)));
  assert.equal(await service!.web.popOut(pressed, chat(0)), 'opened');
  await hasEnded(pages[0]);
  await popper.works();
  for (const page of pages.slice(1)) await page.works();
  await signIn(partsOf(opened.at(-1)!));
  await service!.close();

  // Also when it is the one page signed in, and links wait.
  const all = await serve();
  const alone = await pageOf(all.pane, chat(0));
  await alone.works();
  const waits = [];
  for (let i = 1; i < 8; i++) waits.push(await all.link(chat(i)));
  assert.equal(await all.service!.web.popOut(callers.at(-1)!, chat(0)), 'opened');
  await says(401, '', ask(waits[0].port, '/sign-in', { body: JSON.stringify({ code: waits[0].code }) }));
  await alone.works();
});

// --- the kept port and the sign-in that a browser may keep there (ADR 0103) ---

/** Makes a page that a link opened the page of a new key, as a press on the page will. */
async function keyOf(service: Service, page: Page) {
  await page.works();
  const key = service.web.keep(callers.at(-1)!);
  assert.ok(key);
  return key;
}
const byKey = async (port: number, key: string, more = {}) => JSON.parse((await ask(port, '/sign-in', { body: JSON.stringify({ key, ...more }) })).text || '{}') as { token?: string; elsewhere?: boolean };

// Holds brigade-panel C106.
test('GRIM-850: a fifth chat gets a page on a free port with no mark of the kept one, and a chat with a page there stays', LIMIT, async () => {
  const { link, pane, kept } = await serve();
  const pages = [];
  for (let i = 1; i < 4; i++) pages.push(await pageOf(link, chat(i)));
  // A link that waits counts too.
  await link(chat(4));
  const fifth = await pageOf(link, chat(5));
  assert.notEqual(fifth.port, kept);
  const inPane = await pageOf(pane, chat(6));
  const isMarked = async (port: number) => (await ask(port, '/', { method: 'GET' })).text.includes('<meta name="kept-port"');
  assert.deepEqual(await Promise.all([kept, fifth.port, inPane.port].map(isMarked)), [true, false, false]);
  const again = await pageOf(link, chat(3));
  assert.equal(again.port, kept);
  // A page whose window has closed leaves its place to another.
  await leave(again);
  assert.equal((await link(chat(7))).port, kept);
  await again.works();
});

// Holds brigade-panel C106.
test('GRIM-850: a page whose window closed goes on when it comes back, and counts as open for 30 seconds more', LIMIT, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const { link, service } = await serve();
  const page = await pageOf(link, chat(2));
  await leave(page);
  t.mock.timers.tick(MINUTE / 2 - 1);
  assert.equal(service!.web.isOpen(), true, 'a page that loads again keeps its lead');
  t.mock.timers.tick(1);
  assert.equal(service!.web.isOpen(), false);
  t.mock.timers.tick(MINUTE);
  await service!.web.stand();
  await page.works();
  assert.equal(service!.web.isOpen(), true);
  t.mock.timers.reset();
});

// Holds brigade-panel C190.
test('GRIM-850: with a kept key the port stands with no page on it, also after a restart, and its file holds no key', LIMIT, async t => {
  const { at, link, kept, service } = await serve();
  const page = await pageOf(link, chat(2));
  const key = await keyOf(service!, page);
  await service!.close();
  await closes(kept);
  assert.ok(!filesIn(at.folder).includes(key));
  // The look every 30 seconds would open it too, and never comes here.
  t.mock.timers.enable({ apis: ['setInterval'] });
  const next = await startService({ place: at, version: '0.0.1', settings: DEFAULTS });
  services.push(next!);
  await until(() => takes(kept), 'the port is open again');
  assert.equal((await ask(kept, '/sign-in', { body: JSON.stringify({ key: `${key.slice(1)}A` }) })).status, 401);
  const { token } = await byKey(kept, key);
  assert.ok(token);
  await says(204, '', ask(kept, '/sign-out', { token, body: JSON.stringify({ key }) }));
  await closes(kept);
});

// Holds brigade-panel C190.
test('GRIM-850: a key signs in beside 8 pages of links and ends none, and a second window of it waits for a press, however long the first is hidden', LIMIT, async t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  const { link, kept, service } = await serve();
  const made = await pageOf(link, chat(9));
  const key = await keyOf(service!, made);
  // Another browser's key has a page of its own beside it.
  const elsewhere = await pageOf(link, chat(10));
  const otherKey = await keyOf(service!, elsewhere);
  const pages: Page[] = [];
  for (let i = 0; i < 8; i++) pages.push(await pageOf(link, chat(i)));
  // The page that made the key belongs to its chat no more, and is none of the 8.
  pages.push(await pageOf(link, chat(9)));
  await hasEnded(pages.shift()!);
  await made.works();
  assert.deepEqual(await byKey(kept, key), { elsewhere: true });
  t.mock.timers.tick(MINUTE);
  assert.deepEqual(await byKey(kept, key), { elsewhere: true }, 'a hidden page asks nothing');
  await made.works();
  const { token } = await byKey(kept, key, { take: true });
  await hasEnded(made);
  await elsewhere.works();
  await leave(elsewhere);
  const other = await byKey(kept, otherKey);
  assert.ok(other.token, 'no page of another key is waited for');
  await says(200, '{}', ask(kept, '/call', { token }));
  // A window that closed leaves its place with no press.
  await leave({ port: kept, token: token! });
  const last = await byKey(kept, key);
  assert.ok(last.token);
  await says(401, '', ask(kept, '/call', { token }));
  await says(200, '{}', ask(kept, '/call', { token: other.token }));
  for (const page of pages) await page.works();
  t.mock.timers.reset();
});

// Holds brigade-panel C106.
test('GRIM-850: while another program holds the kept port, a page opens on a free one and can keep no sign-in', LIMIT, async () => {
  const { link, kept, service } = await serve();
  const other = net.createServer().listen(kept, '127.0.0.1');
  await once(other, 'listening');
  try {
    const page = await pageOf(link, chat(2));
    assert.notEqual(page.port, kept);
    assert.ok(!(await ask(page.port, '/', { method: 'GET' })).text.includes('<meta name="kept-port"'));
    await page.works();
    assert.equal(service!.web.keep(callers.at(-1)!), undefined);
  } finally {
    other.close();
  }
});

// Holds brigade-panel C190.
test('GRIM-850: a kept key ends when the number in brigade-port.json changes', LIMIT, async () => {
  const { at, link, service } = await serve();
  const key = await keyOf(service!, await pageOf(link, chat(2)));
  const moved = await freePort();
  writeFileSync(join(at.folder, 'brigade-port.json'), JSON.stringify({ port: moved }));
  assert.equal((await link(chat(3))).port, moved);
  await says(401, '', ask(moved, '/sign-in', { body: JSON.stringify({ key }) }));
});

// Holds brigade-panel C106.
test('GRIM-850: a first link opens while a page on another port is open', LIMIT, async t => {
  const { pane, link, kept } = await serve();
  await pageOf(pane, chat(2));
  // The wait for a port to close has a limit on this clock, which stands still.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  assert.equal((await comes(link(chat(3)), 'the link opens')).port, kept);
  t.mock.timers.reset();
});

// Holds brigade-panel C190.
test('GRIM-850: the end of all kept keys ends every page on the kept port, and a page on a free port goes on', LIMIT, async () => {
  const { link, pane, kept, service } = await serve();
  const inPane = await pageOf(pane, chat(1));
  await inPane.works();
  assert.equal(service!.web.keep(callers.at(-1)!), undefined, 'a page there can keep no sign-in');
  const page = await pageOf(link, chat(2));
  const key = await keyOf(service!, await pageOf(link, chat(3)));
  const waits = await link(chat(4));
  assert.equal(service!.web.endKept(), true);
  await hasEnded(page);
  await closes(kept);
  await inPane.works();
  // On the next page there, neither the key nor the link that waited counts.
  await link(chat(2));
  await says(401, '', ask(kept, '/sign-in', { body: JSON.stringify({ key }) }));
  await says(401, '', ask(kept, '/sign-in', { body: JSON.stringify({ code: waits.code }) }));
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

/** The name and text of every file in a folder, but for the one that keeps the page's port (ADR 0103). */
const filesIn = (folder: string) =>
  (readdirSync(folder, { recursive: true }) as string[]).filter(name => name !== 'brigade-port.json' && statSync(join(folder, name)).isFile()).map(name => `${name}\n${readFileSync(join(folder, name), 'utf8')}`).join('\n');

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

// Holds incantation C172 and brigade-panel C191.
for (const file of PORT_FILES) test(`a page on a free port never listens on the one in ${file}`, async t => {
  const { at, pane } = await serve();
  const offered = keepsFirstFree(t, join(at.folder, file));
  const made = await pane();
  assert.ok(offered());
  assert.notEqual(made.port, offered());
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
async function startChrome(t: TestContext, path = chrome) {
  // One of its own, for Chrome leaves the file with its port behind.
  const profile = mkdtempSync(join(work, 'profile-'));
  assert.ok(path, 'the runner has the browser');
  // Chrome gives a tab behind another the lowest priority, and on a busy macOS runner one never answered (GRIM-661).
  const alike = ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'];
  // On a Mac, `--use-mock-keychain` keeps Chrome from waiting on a keychain dialog that nobody sees. That this is what silenced one is not shown (GRIM-694).
  const child = spawn(path, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--use-mock-keychain', ...alike, '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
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
  /** Each request of each page, by its id: where it went, and what Chrome says became of it. A page hears only "Failed to fetch" (GRIM-892). */
  const requests = new Map<string, { page: string; went: string; came: string }>();
  socket.addEventListener('message', ({ data }) => {
    const { method, params, sessionId } = JSON.parse(data);
    // The path alone: a page's address can hold its code.
    if (method === 'Network.requestWillBeSent' && params.request.url.startsWith('http:')) requests.set(params.requestId, { page: sessionId, went: `${params.request.method} ${new URL(params.request.url).pathname}`, came: 'no answer yet' });
    const one = requests.get(params?.requestId);
    if (one && method === 'Network.responseReceived') one.came = String(params.response.status);
    if (one && method === 'Network.loadingFailed') one.came = params.errorText;
  });
  const requestsOf = (page: string) => [...requests.values()].filter(one => one.page === page).slice(-6).map(({ went, came }) => `${went}: ${came}`).join(', ');
  return { tell: chromeTold(socket, t), end, requestsOf };
}

/** A headless Chrome that answers. Gives what opens a tab. */
async function browser(t: TestContext, path?: string) {
  const { tell, requestsOf } = await answeringChrome(() => startChrome(t, path), t);
  return async (url: string) => {
    const { targetId } = await tell('Target.createTarget', { url });
    const { sessionId } = await tell('Target.attachToTarget', { targetId, flatten: true });
    // So that the page's crash, its dialog and its last events reach chromeTold.
    await tell('Page.enable', {}, sessionId);
    await tell('Network.enable', {}, sessionId);
    const run = async (expression: string) => (await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.value;
    return {
      run,
      /** The last requests of the page, and what Chrome says became of each. */
      requests: () => requestsOf(sessionId),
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
      go: (address: string) => tell('Page.navigate', { url: address }, sessionId),
      /** What keeps the browser from installing the page as an app, as the browser itself says. */
      installErrors: async () => (await tell('Page.getInstallabilityErrors', {}, sessionId)).installabilityErrors.map(({ errorId }: { errorId: string }) => errorId),
      /** A page behind another tab is hidden, and asks nothing. */
      front: () => tell('Page.bringToFront', {}, sessionId),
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

// Holds brigade-panel C106.
test('GRIM-850: in Chrome a press is answered while 4 pages of links and the page of a key each hold a look on the kept port', IN_CHROME, async t => {
  const looks = new Set<object>();
  const pressed: object[] = [];
  const answer = async (body: unknown, caller: object) => {
    if ((body as { tool?: string }).tool === 'a_press') return (pressed.push(caller), { isDone: true });
    looks.add(caller);
    return new Promise<object>(() => {});
  };
  const { link, opened, service, kept } = await serve({ answer });
  const openTab = await browser(t);
  const tabs = [];
  for (let i = 1; i <= 5; i++) {
    await link(chat(i));
    tabs.push(await openTab(opened.at(-1)!.args[0]));
    await until(() => looks.size === i, `${i} pages hold a look`);
    if (i === 1) assert.ok(service!.web.keep([...looks][0]), 'the first page is the key\'s');
  }
  assert.ok(opened.every(one => partsOf(one).port === kept));
  const press = "fetch('/call', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + sessionStorage.getItem('token') }, body: JSON.stringify({ tool: 'a_press' }) }).then(answer => answer.json()).then(({ isDone }) => isDone)";
  // The browser fetches the last page's icon on a connection of its own, which closes by itself.
  await until(() => sidesAt(kept).length === 5, 'each look is still held, and nothing else is');
  // None ever gets an answer, so the press had a connection of its own.
  for (const tab of tabs) {
    const answered = await tab.run(press).catch(async problem => {
      // Chrome may tell of the request after the page does.
      await tab.run('1').catch(() => {});
      throw new Error(`${problem.message}; this page's last requests: ${tab.requests()}`, { cause: problem });
    });
    assert.equal(answered, true);
  }
  assert.equal(new Set(pressed).size, 5);
});

// Holds brigade-panel C190.
test('GRIM-850: in Chrome a tab of a link that has ended stays ended in a browser that keeps a key, and never sends that key', IN_CHROME, async t => {
  const { link, opened, kept } = await serve({ answer: null });
  const openTab = await browser(t);
  await link(chat(1));
  const first = await openTab(opened.at(-1)!.args[0]);
  await first.shows(SIGNED_IN);
  await link(chat(1));
  await first.shows(ENDED);
  await first.run("document.getElementById('panel').replaceChildren(); localStorage.setItem('key', 'x'.repeat(43))");
  await first.front();
  await first.reload();
  await first.shows(ENDED);
  // A key that the service refuses is dropped by whoever sends it, so this one was not sent.
  assert.equal(await first.run("localStorage.getItem('key')"), 'x'.repeat(43));
  const app = await openTab(`http://127.0.0.1:${kept}/`);
  await app.shows('This app is signed out');
  assert.equal(await app.run("localStorage.getItem('key')"), null, 'the control: a tab with no link sends it');
});

const EDGES = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/usr/bin/microsoft-edge'];
for (const [name, path] of [['Chrome', chrome], ['Edge', EDGES.find(path => existsSync(path))]] as const) {
  // Holds brigade-panel C192, brigade-panel C195.
  test(`GRIM-850: ${name} finds nothing that keeps Brigade from being installed; the app opens by its key, and without the service on its own page`, { timeout: 280_000, skip: path === undefined && !process.env.GITHUB_ACTIONS && `no ${name} here` }, async t => {
    assert.ok(path, `the runner has ${name}`);
    const { link, opened, kept, service, at } = await serve({ answer: null });
    await link();
    const tab = await (await browser(t, path))(opened.at(-1)!.args[0]);
    await tab.shows(SIGNED_IN);
    assert.deepEqual(await tab.installErrors(), []);
    const manifest = async (port: number) => JSON.parse((await ask(port, '/manifest.webmanifest', { method: 'GET' })).text);
    const { id, name: called, icons } = await manifest(kept);
    assert.deepEqual([id, called, icons[0].src], ['/', 'Brigade', '/icon-192.png']);
    // The browser says that it is installed, and the page keeps its sign-in.
    await tab.run("dispatchEvent(new Event('appinstalled'))");
    await until(() => tab.run("navigator.serviceWorker.getRegistration().then(one => one?.active?.state === 'activated')"), 'the worker is there');
    await tab.go('about:blank');
    await service!.close();
    await tab.go(`http://127.0.0.1:${kept}/`);
    await until(() => tab.run("document.body.innerText.includes('Brigade is not running') && document.body.innerText.includes('open the Brigade page from it in your browser')"), 'the page for when nothing answers');
    const next = await startService({ place: at, version: '0.0.1', settings: DEFAULTS });
    services.push(next!);
    await tab.shows(SIGNED_IN);
    // A press within half a second of the focus reaches no button. The token goes as **Sign out** is pressed, before any answer.
    const out = "[...document.querySelectorAll('button')].find(button => button.textContent === 'Sign out').click()";
    assert.equal(await tab.run(`dispatchEvent(new Event('focus')); ${out}; sessionStorage.getItem('token') !== null`), true);
    await tab.run(`{ const now = Date.now; Date.now = () => now() + 1000; ${out}; }`);
    await tab.shows('This app is signed out');
  });
}

// Holds brigade-panel C196.
test('GRIM-850: a page on a free port, the Browser pane\'s included, has no manifest and no worker', LIMIT, async () => {
  const { link, pane, kept } = await serve({ answer: null });
  await link(chat(1));
  const { port } = await pane(chat(2));
  for (const [at, has] of [[kept, true], [port, false]] as const) assert.equal((await ask(at, '/', { method: 'GET' })).text.includes('rel="manifest"'), has);
  for (const path of ['/manifest.webmanifest', '/worker.js', '/icon-192.png']) {
    assert.equal((await ask(kept, path, { method: 'GET' })).status, 200, path);
    assert.equal((await ask(port, path, { method: 'GET' })).status, 404, path);
  }
});
