// The way into the phone room over Tailscale (docs/adr/0104). No Tailscale is reached: serve-stand-in.mts does with each
// request what `tailscale serve` does, and one of them stands for one phone with an address of its own.

import { after, afterEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { loadBrigadeDeps } from './deps.ts';
import { freePort } from './free-port.mts';
import { ADDRESS, ask, CERT, joined, NAME as PC, roomOptions, type Asking } from './phone-kit.mts';
import { openPhoneAccess, type PhoneOptions } from './phone.ts';
import type { Place } from './phone-place.ts';
import { openPhoneStore } from './phone-store.ts';
import { COOKIE, type PhoneAccess } from './room-door.ts';
import { openServe, type Serving } from './serve-stand-in.mts';
import { answeringChrome, chromeTold, comes, shortTmp, until } from './wait.mts';
import { PHONE_HOST_SAYS, PHONE_SAYS } from './words.ts';
import { phonePanelPage } from '../panel/assemble.ts';
import { phoneVoicePage } from '../voice/page.ts';

const NAME = 'my-computer.example.ts.net';
const STRICT = 'max-age=7776000';

const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbt-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const ends: (() => void)[] = [];
afterEach(() => ends.splice(0).reverse().forEach(end => end()));
const { dir: DEPS, ws: WS } = await loadBrigadeDeps();
let places = 0;

type Opening = Partial<PhoneOptions> & { folder?: string; visit?: string };
/** A room with both ways in. */
async function open({ folder = join(work, String(places++)), visit, ...rest }: Opening = {}) {
  mkdirSync(folder, { recursive: true });
  const port = await freePort();
  const counted: string[] = [];
  const held = { inside: 0, codes: 0 };
  const access: PhoneAccess = openPhoneAccess({
    ws: WS,
    folder,
    port,
    ...(roomOptions as Required<Pick<PhoneOptions, 'readNetwork' | 'interfaces' | 'certificate'>>),
    page: { html: '<!doctype html><title>phone</title>', policy: "default-src 'none'" },
    answerPage: async (body: any) => ({ data: { tool: body.tool } }),
    counted: what => counted.push(what),
    newCode: () => `ABCD-EF${'GHJKLMNPQRSTUVWXYZ'[held.codes++ % 18]}2`,
    away: { name: NAME, opened: inside => (held.inside = inside), arrives: path => path === visit },
    ...(process.env.GRIMOIRE_PHONE_HOST === 'voice' ? { keepsSwitch: false, hostSays: PHONE_HOST_SAYS.service } : {}),
    ...rest,
  });
  ends.push(() => access.close());
  await access.on();
  const host = `${NAME}:${port}`;
  /** One phone in the person's Tailscale network. */
  const device = async (from?: string, more: Partial<Serving> = {}) => {
    const serve = await openServe({ inside: () => held.inside, pair: CERT, ...(from ? { from } : {}), ...more });
    ends.push(serve.close);
    const headers = { Host: host, Origin: `https://${host}` };
    return {
      port: serve.port,
      headers,
      ask: (path: string, { headers: others, ...asking }: Asking = {}) => ask(serve.port, path, { ...asking, headers: { ...headers, ...others } }),
      join: (person = 'Maya', code = access.joinCode('tailscale')) => joined(serve.port, person, 'Pixel', headers, code),
      socket: (keys: Keys, ticket: string) => socketAt(serve.port, host, keys, ticket),
    };
  };
  return { access, folder, port, host, held, counted, device };
}

type Keys = { cookie: string; key: string };
/** Opens a phone's sound socket. Answers it, or the status that refused it with the strict header it had. */
function socketAt(port: number, host: string, { cookie }: Keys, ticket: string): Promise<{ status: number; strict?: string; socket: InstanceType<typeof WS.WebSocket> }> {
  const socket = new WS.WebSocket(`wss://${ADDRESS}:${port}/socket`, [ticket], { ca: CERT.cert, servername: `${PC}.local`, origin: `https://${host}`, headers: { Host: host, Cookie: `${COOKIE}=${cookie}` } } as any);
  ends.push(() => socket.terminate());
  socket.on('error', () => {});
  return comes(new Promise(done => {
    socket.on('open', () => done({ status: 101, socket }));
    socket.on('unexpected-response', (_request, response) => {
      const { statusCode, headers } = response as http.IncomingMessage;
      done({ status: statusCode!, strict: headers['strict-transport-security'], socket });
    });
  }), 'the socket is answered');
}

type Raw = { method?: string; path?: string; headers?: Record<string, string | string[] | undefined>; body?: string; length?: number; cut?: AbortSignal };
/** One request straight at the listener on 127.0.0.1, with just these headers. With a `length` past its body, the listener waits for the rest. */
function raw(port: number, { method = 'GET', path = '/voice', headers = {}, body = '', length, cut }: Raw) {
  const all = Object.fromEntries(Object.entries({ ...(method === 'POST' ? { 'Content-Length': String(length ?? body.length) } : {}), ...headers }).filter(([, value]) => value !== undefined)) as http.OutgoingHttpHeaders;
  const request = http.request({ host: '127.0.0.1', port, path, method, headers: all, setHost: false, agent: false, signal: cut });
  ends.push(() => request.destroy());
  const answer = new Promise<{ status: number; strict?: string }>((done, failed) => {
    const answered = (response: http.IncomingMessage) => {
      response.resume();
      done({ status: response.statusCode!, strict: response.headers['strict-transport-security'] as string | undefined });
    };
    request.on('response', answered);
    request.on('upgrade', answered);
    request.on('error', failed);
  });
  answer.catch(() => {});
  request.write(body);
  if (length === undefined) request.end();
  return answer;
}
/** What Tailscale and a phone's page set on a call. */
const proper = (host: string, from = '100.64.0.7') => ({ Host: host, 'X-Forwarded-For': from, Origin: `https://${host}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' });

// Holds incantation C180.
test('C180: over Tailscale a phone joins, calls, opens a sound socket and comes back with its key, and each answer has the strict header', async () => {
  const { access, device, folder } = await open();
  const phone = await device();
  const page = await phone.ask('/voice', { method: 'GET' });
  const maya = await phone.join();
  const view = { ...maya, body: JSON.stringify({ tool: 'voice_view' }) };
  const call = await phone.ask('/call', view);
  assert.deepEqual([page.status, call.status, call.json.data.tool], [200, 200, 'voice_view']);
  const ticket = await phone.ask('/ticket', maya);
  assert.equal((await phone.socket(maya, ticket.json.ticket)).status, 101);
  const [row] = access.status().phones;
  assert.deepEqual([row!.way, row!.address], ['tailscale', '100.64.0.7'], "the caller's own address, and not this computer's");

  const refusals = await Promise.all([phone.ask('/nowhere'), phone.ask('/voice'), phone.ask('/call'), phone.ask('/call', { headers: { Origin: 'https://example.com' } })]);
  assert.deepEqual(refusals.map(({ status }) => status), [404, 405, 401, 403]);
  const upgrade = await phone.socket(maya, ticket.json.ticket);
  assert.equal(upgrade.status, 401, 'a ticket counts once');
  for (const strict of [...[page, call, ticket, maya.answer, ...refusals].map(({ headers }) => headers['strict-transport-security']), upgrade.strict]) assert.equal(strict, STRICT);

  access.close();
  const again = await open({ folder });
  assert.equal((await (await again.device()).ask('/call', view)).status, 200, 'a new start of the room');
});

// Holds incantation C181.
test('C181: over Tailscale a request or an upgrade with another Host, with no one address of its caller, or from the internet is refused before its body is read', async () => {
  const { access, host, held, counted, device } = await open();
  const phone = await device();
  const maya = await phone.join();
  const good = proper(host);
  const strange: [string, Raw['headers']][] = [
    ['host', { ...good, Host: 'example.com' }],
    ['host', { ...good, Host: `127.0.0.1:${held.inside}` }],
    ['host', { ...good, Host: NAME }],
    ['host', { ...good, Host: undefined }],
    ['caller', { ...good, 'X-Forwarded-For': undefined }],
    ['caller', { ...good, 'X-Forwarded-For': '' }],
    ['caller', { ...good, 'X-Forwarded-For': 'phone' }],
    ['caller', { ...good, 'X-Forwarded-For': '100.64.0.7, 100.64.0.8' }],
    ['caller', { ...good, 'X-Forwarded-For': ['100.64.0.7', '100.64.0.8'] }],
    ['funnel', { ...good, 'Tailscale-Funnel-Request': '?1' }],
    ['funnel', { ...good, 'Tailscale-Funnel-Request': '' }],
  ];
  const upgrade = async (headers: Raw['headers']) => {
    const { json } = await phone.ask('/ticket', maya);
    return raw(held.inside, { path: '/socket', headers: { ...headers, Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Key': 'AAAAAAAAAAAAAAAAAAAAAA==', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Protocol': json.ticket, Cookie: `${COOKIE}=${maya.cookie}` } });
  };
  const body = JSON.stringify({ person: 'Sam', phone: 'Pixel', code: access.joinCode('tailscale') });
  for (const [word, headers] of strange) {
    const what = `${word}: ${JSON.stringify(headers)}`;
    counted.length = 0;
    // The rest of its body never comes.
    assert.deepEqual(await comes(raw(held.inside, { method: 'POST', path: '/join', headers, body, length: 1000 }), 'an answer before the body'), { status: 403, strict: STRICT }, what);
    assert.deepEqual(await upgrade(headers), { status: 403, strict: STRICT }, what);
    assert.deepEqual(counted, [`refused: ${word}`, `refused: ${word}`], what);
  }
  assert.equal(access.status().phones.length, 1);
  assert.equal((await upgrade(good)).status, 101);
  assert.equal((await raw(held.inside, { method: 'POST', path: '/join', headers: good, body })).status, 200);
  const visitor = await device(undefined, { isFunnel: true });
  assert.equal((await visitor.ask('/voice', { method: 'GET' })).status, 403);
  const takes = (address: string) => new Promise<boolean>(done => {
    const socket = net.connect(held.inside, address, () => done(true));
    socket.on('error', () => done(false));
    ends.push(() => socket.destroy());
  });
  assert.equal(await takes('127.0.0.1'), true);
  // On macOS no other address of the loopback network exists.
  if (process.platform !== 'darwin') assert.equal(await comes(takes('127.0.0.2'), 'an answer at another address'), false, 'the plain listener is on 127.0.0.1 alone');
});

// Holds incantation C182.
test("C182: on the home network the headers that Tailscale sets change nothing, and limits count the connection's own address", async () => {
  const { access, port } = await open();
  const set = (from: string) => ({ 'X-Forwarded-For': from, 'Tailscale-Funnel-Request': '?1', 'Tailscale-User-Login': 'maya@example.com' });
  await joined(port, 'Maya', 'Pixel', set('100.64.0.7'), access.joinCode());
  assert.equal(access.status().phones[0]!.address, ADDRESS);
  const join = (code: string, from: string) => ask(port, '/join', { headers: set(from), body: JSON.stringify({ person: 'Sam', phone: 'Pixel', code }) });
  for (let i = 1; i <= 10; i++) assert.deepEqual((await join('AAAA-AAAA', `100.64.0.${i}`)).json, { refused: PHONE_SAYS.code });
  assert.deepEqual((await join(access.joinCode()!, '100.64.0.99')).json, { refused: PHONE_SAYS.tries });
});

// Holds incantation C183.
test('C183: over Tailscale the limits count each phone by itself, and a phone past its own takes nothing from the others', async () => {
  const visit = '/a-visit-of-brigade';
  const { access, host, held, counted, device } = await open({ visit });
  /** A call whose body never ends. */
  const hang = (from: string, cut?: AbortSignal) => raw(held.inside, { method: 'POST', path: '/call', headers: proper(host, from), length: 1000, cut });
  const look = (from: string) => raw(held.inside, { headers: proper(host, from) });
  const answered: number[] = [];
  const cut = new AbortController();
  for (let i = 0; i < 50; i++) void hang('100.64.0.1', cut.signal).then(({ status }) => answered.push(status), () => {});
  assert.equal((await look('100.64.0.9')).status, 200, 'another phone, in the middle of them');
  await until(() => answered.length === 45, 'all but five are refused');
  assert.deepEqual([...new Set(answered)], [429]);
  assert.deepEqual(counted.filter(what => what === 'refused: requests').length, 45);
  const maya = await device('100.64.0.2');
  // Two sockets for each address, beside its calls. A phone keeps one, so these are of three browsers there.
  const sockets: Awaited<ReturnType<typeof maya.socket>>[] = [];
  const opens = async (keys: Keys) => maya.socket(keys, (await maya.ask('/ticket', keys)).json.ticket);
  for (const person of ['Maya', 'Omar', 'Lea']) {
    const keys = await maya.join(person);
    sockets.push(await opens(keys));
    assert.equal((await maya.ask('/call', { ...keys, body: '{}' })).status, 200);
  }
  assert.deepEqual(sockets.map(({ status }) => status), [101, 101, 429]);
  // What ends gives its place back, cut half way too.
  sockets[0]!.socket.terminate();
  const lea = await maya.join('Lea');
  await until(async () => (await opens(lea)).status === 101, 'a new socket takes the place of the closed one');
  assert.equal((await look('100.64.0.1')).status, 429);
  cut.abort();
  await until(async () => (await look('100.64.0.1')).status === 200, 'the cut calls gave their places back');

  const [sam, ali] = [await device('100.64.0.3'), await device('fd7a:115c:a1e0::4')];
  const wrong = () => sam.ask('/join', { body: JSON.stringify({ person: 'Sam', phone: 'Pixel', code: 'AAAA-AAAA' }) });
  for (let i = 0; i < 10; i++) assert.deepEqual((await wrong()).json, { refused: PHONE_SAYS.code });
  assert.deepEqual((await wrong()).json, { refused: PHONE_SAYS.tries });
  await ali.join('Ali');

  // The two sockets and 38 of these 50 fill the way: only Brigade's own visit still arrives.
  for (let i = 10; i < 20; i++) for (let j = 0; j < 5; j++) void hang(`100.64.1.${i}`).then(({ status }) => answered.push(status), () => {});
  await until(() => answered.length === 45 + 12, 'the way is full');
  assert.equal((await ali.ask('/voice', { method: 'GET' })).status, 429);
  assert.equal((await ali.ask(visit, { method: 'GET' })).status, 204);
  assert.equal((await ask(access.listening()!.port, '/voice', { method: 'GET' })).status, 200, 'the way at home has limits of its own');
});

// Holds incantation C184.
test('C184: a code, a key or a ticket of one way into the phone room opens nothing on the other', async () => {
  const { access, port, folder, device } = await open();
  const phone = await device();
  const wrong = { refused: PHONE_SAYS.code };
  const join = (code?: string) => ({ body: JSON.stringify({ person: 'Sam', phone: 'Pixel', code }) });
  assert.deepEqual((await phone.ask('/join', join(access.joinCode()))).json, wrong);
  assert.deepEqual((await ask(port, '/join', join(access.joinCode('tailscale')))).json, wrong);
  const away = await phone.join('Maya');
  const home = await joined(port, 'Omar', 'Pixel', {}, access.joinCode());
  assert.deepEqual([(await phone.ask('/call', away)).status, (await ask(port, '/call', home)).status], [200, 200]);
  assert.deepEqual([(await phone.ask('/call', home)).status, (await ask(port, '/call', away)).status], [401, 401]);
  const { json: ticket } = await ask(port, '/ticket', home);
  assert.equal((await phone.socket(home, ticket.ticket)).status, 401);

  // The owner's own name may be this computer's Tailscale name too, on the way at home.
  const store = openPhoneStore(folder);
  const key = { cookie: away.cookie, header: away.key };
  assert.equal(store.find(key, Date.now(), { byName: NAME }), undefined);
  assert.equal(store.find(key, Date.now(), { byName: NAME, over: 'tailscale' })?.person, 'Maya');
});

const PLACE: Place = { interface: 'en0', address: ADDRESS, prefix: 24, router: '192.0.2.1', hardware: '02:00:00:00:00:01' };

test("GRIM-505: a phone that joined over Tailscale stays joined when a room that holds to one network ends, and its line goes on through a new certificate at home", async () => {
  const { access, port, device } = await open({ oneNetwork: true, readNetwork: async () => ({ address: ADDRESS, place: PLACE }) });
  const phone = await device();
  const maya = await phone.join('Maya');
  const omar = await joined(port, 'Omar', 'Pixel', {}, access.joinCode());
  const open1 = async (at: number, host: string, keys: Keys, ticket: string) => (await socketAt(at, host, keys, ticket)).socket;
  const away = await open1(phone.port, phone.headers.Host, maya, (await phone.ask('/ticket', maya)).json.ticket);
  const home = await open1(port, `${ADDRESS}:${port}`, omar, (await ask(port, '/ticket', omar)).json.ticket);
  const gone = new Promise(done => home.on('close', done));
  await access.renew();
  await comes(gone, 'the line at home ends');
  const heard = new Promise(done => (away.on('pong', () => done('goes on')), away.on('close', () => done('ended'))));
  away.ping();
  assert.equal(await comes(heard, 'the line over Tailscale answers'), 'goes on');
  assert.equal((await phone.ask('/call', maya)).status, 200);

  await access.off();
  assert.deepEqual(access.status().phones.map(({ person, way }) => [person, way]), [['Maya', 'tailscale']]);
  await access.on();
  assert.equal((await phone.ask('/call', maya)).status, 200);
});

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const chrome = CHROMES.find(path => path && existsSync(path));

/** A headless Chrome that finds `host` at `port` of this computer, and answers. Gives what opens a tab. */
async function browser(t: TestContext, host: string, port: number) {
  const start = async () => {
    const profile = mkdtempSync(join(work, 'profile-'));
    assert.ok(chrome, 'the runner has a Chrome');
    const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--use-mock-keychain', '--mute-audio', '--disable-renderer-backgrounding', '--ignore-certificate-errors', `--host-resolver-rules=MAP ${host} 127.0.0.1:${port}`, '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
    await once(child, 'spawn');
    const gone = once(child, 'exit');
    const end = () => (child.kill('SIGKILL'), comes(gone, 'Chrome has ended'));
    t.after(end);
    const [, at, path] = await until(() => /^(\d+)\r?\n(\/devtools\/browser\/[\w-]+)$/.exec(readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim()), 'Chrome wrote its debugging port');
    const socket = new WebSocket(`ws://127.0.0.1:${at}${path}`);
    await comes(once(socket, 'open'), 'Chrome takes the debugging connection');
    return { tell: chromeTold(socket, t), end };
  };
  const { tell } = await answeringChrome(start, t);
  return async (url: string) => {
    const { targetId } = await tell('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await tell('Target.attachToTarget', { targetId, flatten: true });
    await tell('Page.enable', {}, sessionId);
    await tell('Page.navigate', { url }, sessionId);
    return async (expression: string) => (await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId)).result?.value;
  };
}
const PRESS = "(() => { const button = [...document.querySelectorAll('button')].find(node => node.textContent.trim() === 'Join' && node.getClientRects().length > 0); button?.click(); return button !== undefined; })()";

// Holds incantation C183.
test('C183: both pages load cold and join over HTTP/2 with nothing refused', { skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' }, async t => {
  for (const path of ['/voice', '/brigade']) {
    const { access, host, counted, device } = await open({ page: phoneVoicePage(DEPS), brigade: { page: phonePanelPage(DEPS), answer: async () => ({ data: {} }) } });
    let underWay = 0;
    let most = 0;
    const handed: string[] = [];
    const phone = await device(undefined, {
      handed(at, version) {
        handed.push(`${version} ${at}`);
        most = Math.max(most, ++underWay);
        return () => underWay--;
      },
    });
    const tab = await (await browser(t, host, phone.port))(`https://${host}${path}#join=${access.joinCode('tailscale')}`);
    await until(() => tab(PRESS), 'the page shows Join');
    const call = path === '/voice' ? '/call' : '/brigade/call';
    await until(() => handed.includes(`2.0 ${call}`) && access.status().phones.length === 1, 'the page joined and calls');
    t.diagnostic(`${path}: ${most} under way at most; ${JSON.stringify(handed.slice(0, 20))}`);
    assert.deepEqual(counted.filter(what => /^refused: (requests|connections)$/.test(what)), []);
  }
});
