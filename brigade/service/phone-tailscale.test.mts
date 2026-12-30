// The way into the phone room over Tailscale (docs/adr/0104). No Tailscale is reached: serve-stand-in.mts does with each
// request what `tailscale serve` does, and one of them stands for one phone with an address of its own.

import { after, afterEach, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBrigadeDeps } from './deps.ts';
import { fakeCertificate } from './fake-certificate.mts';
import type { Call } from './fake-tailscale.mts';
import { freePort } from './free-port.mts';
import { ADDRESS, ask, CERT, joined, NAME as PC, roomOptions, type Asking } from './phone-kit.mts';
import { openPhoneAccess, type PhoneOptions } from './phone.ts';
import type { Caller } from './members.ts';
import { openPhoneCalls, writePhoneFile } from './phone-calls.ts';
import type { Place } from './phone-place.ts';
import { openPhoneStore } from './phone-store.ts';
import { COOKIE, TAILSCALE_FILE, type Network, type PhoneAccess } from './room-door.ts';
import { ownConfig } from './ports.ts';
import { openRoomSwitch, type RoomSwitch } from './room-switch.ts';
import { openServe, routeStandIn, type Serving } from './serve-stand-in.mts';
import { openTailscale, statusWithin, visitWith, type Away } from './tailscale.ts';
import { answeringChrome, chromeTold, comes, HANG_MS, shortTmp, until, untilEnded } from './wait.mts';
import { PHONE_HOST_SAYS, PHONE_SAYS } from './words.ts';
import { phonePanelPage } from '../panel/assemble.ts';
import type { Multiplayer, RoomChange } from '../voice/browser.ts';
import { phoneVoicePage } from '../voice/page.ts';

const NAME = 'my-computer.example.ts.net';
const STRICT = 'max-age=7776000';
const FAKE = fileURLToPath(new URL('./fake-tailscale.mts', import.meta.url));
const PAIR = fakeCertificate([NAME]);

const work = realpathSync.native(mkdtempSync(join(shortTmp(), 'gbt-')));
after(() => rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
const ends: (() => void)[] = [];
afterEach(() => ends.splice(0).reverse().forEach(end => end()));
const { dir: DEPS, ws: WS } = await loadBrigadeDeps();
let places = 0;

type Opening = Partial<PhoneOptions> & { folder?: string; visit?: string; isOn?: boolean; isChosen?: boolean };
/** A room with both ways in: turned on, with a yes to the name, unless the test does that itself. */
async function open({ folder = join(work, String(places++)), visit, isOn = true, isChosen = isOn, ...rest }: Opening = {}) {
  mkdirSync(folder, { recursive: true });
  const port = await freePort();
  const counted: string[] = [];
  const { held: route, open: tailscale } = routeStandIn(NAME, visit);
  const held = { route, codes: 0, get inside() { return route.inside; } };
  const access: PhoneAccess = openPhoneAccess({
    ws: WS,
    folder,
    port,
    ...(roomOptions as Required<Pick<PhoneOptions, 'readNetwork' | 'interfaces' | 'certificate'>>),
    page: { html: '<!doctype html><title>phone</title>', policy: "default-src 'none'" },
    answerPage: async (body: any) => ({ data: { tool: body.tool } }),
    counted: what => counted.push(what),
    failed: (what, problem) => counted.push(`${what} ${problem}`),
    newCode: () => `ABCD-EF${'GHJKLMNPQRSTUVWXYZ'[held.codes++ % 18]}2`,
    tailscale,
    ...(process.env.GRIMOIRE_PHONE_HOST === 'voice' ? { keepsSwitch: false, hostSays: PHONE_HOST_SAYS.service } : {}),
    ...rest,
  });
  ends.push(() => access.close());
  if (isOn) await access.on();
  if (isChosen) await access.away({ name: NAME });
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
  // The voice server keeps no switch: there a person turns the room on again. The yes to the name is kept in both.
  const again = await open({ folder, isOn: process.env.GRIMOIRE_PHONE_HOST === 'voice', isChosen: false });
  await until(() => again.access.status().away?.state === 'up', 'the way comes back by itself');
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

  const old = access.joinCode('tailscale');
  await access.off();
  assert.deepEqual(access.status().phones.map(({ person, way }) => [person, way]), [['Maya', 'tailscale']]);
  await access.on();
  assert.ok(access.joinCode('tailscale') && access.joinCode('tailscale') !== old, 'each on has a new code');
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

/** Whether a word is anywhere in a text. */
const holds = (text: string, word: string) => text.split(word).length > 1;
const filesOf = (folder: string) => readdirSync(folder).sort();
const NETWORK = { oneNetwork: true, readNetwork: async () => ({ address: ADDRESS, place: PLACE }) };

// Holds incantation C179.
test('C179: until somebody chooses Tailscale, nothing asks for it, and the status and the files of the room say nothing of it', async () => {
  for (const more of [{}, NETWORK]) {
    const { access, folder, held } = await open({ isChosen: false, ...more });
    const said = [access.status(), await access.renew(), await access.off(), await access.on(), await access.openHome(), await access.erase()];
    assert.ok(said.every(status => !('away' in status) && !('isHomeWaiting' in status)), JSON.stringify(said));
    assert.deepEqual([held.route.starts, held.route.looks, held.inside], [[], 0, 0]);
    assert.ok(!filesOf(folder).includes(TAILSCALE_FILE));
    if ('oneNetwork' in more) {
      await access.on();
      assert.ok(!existsSync(join(folder, 'phone.on')), 'no file keeps the switch');
    }
  }
});

/** The way with the real ./tailscale.ts over a made-up command. The home way stays closed: both would take the one port of 127.0.0.1. */
async function withCommand(folder = join(work, String(places++))) {
  mkdirSync(folder, { recursive: true });
  const status = { Version: '1.106.7', BackendState: 'Running', Self: { DNSName: `${NAME}.`, TailscaleIPs: ['127.0.0.1'] } };
  writeFileSync(join(folder, 'world.json'), JSON.stringify({ status, pair: PAIR }));
  const command = { file: process.execPath, args: [FAKE, folder], typed: 'tailscale' };
  const room = await open({
    folder,
    isChosen: false,
    readNetwork: async () => ({ refused: 'public' }),
    tailscale: options => openTailscale({ ...options, system: { find: () => command, status: statusWithin(HANG_MS), visit: visitWith([PAIR.cert]) } }),
  });
  const routes = () => readFileSync(join(folder, 'calls.log'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as Call).filter(({ args }) => args[0] === 'serve');
  await room.access.away({ name: NAME });
  await until(() => room.access.status().away?.state === 'up', 'the way is up');
  return { ...room, routes };
}

// Holds incantation C185.
test('C185: the route over Tailscale ends when the room is turned off or erased, when that way is stopped, and with the service', { timeout: 4 * HANG_MS }, async () => {
  await Promise.all((['off', 'stop', 'erase', 'close'] as const).map(async how => {
    const { access, routes } = await withCommand();
    const [route] = routes();
    assert.equal((await fetch(`http://127.0.0.1:${/:(\d+)$/.exec(route!.args.at(-1)!)![1]}/voice`)).status, 403, 'the plain listener is there');
    if (how === 'stop') await access.away('stop');
    else await access[how]();
    await untilEnded([route!.pid, route!.holder]);
    await until(() => fetch(route!.args.at(-1)!).then(() => false, () => true), `${how}: the plain listener has closed`);
    assert.equal(routes().length, 1);
  }));
});

// Holds incantation C185.
test('C185: off answers once the route is gone, and until then its listener stays and lets nobody in', async () => {
  const { access, held, host, device } = await open();
  const maya = await (await device()).join();
  let leave = () => {};
  held.route.leaving = new Promise(done => (leave = done));
  let isOver = false;
  const off = access.off().then(() => (isOver = true));
  await until(() => held.route.stops === 1, 'the route is asked to end');
  const body = '{}';
  assert.equal((await raw(held.inside, { method: 'POST', path: '/call', headers: { ...proper(host), Cookie: `${COOKIE}=${maya.cookie}`, 'x-grimoire-phone': maya.key }, body })).status, 403);
  assert.equal(isOver, false);
  leave();
  await off;
  await assert.rejects(raw(held.inside, { headers: proper(host) }), { code: 'ECONNREFUSED' });
});

/** Presses the room's switch, where nothing refuses. */
const switchOf = (access: PhoneAccess) => {
  const press = openRoomSwitch({ access: () => access });
  return async (...pressed: Parameters<RoomSwitch>) => (await press(...pressed)) as Multiplayer;
};

// Holds incantation C187.
test('C187: the way over Tailscale opens at a yes to the exact name alone, a new name asks again, and the server takes no such act from the frame of an app', async () => {
  const { access, held, folder } = await open({ isChosen: false });
  const press = switchOf(access);
  for (const change of [{ away: { name: NAME } }, { away: 'look' }, { away: 'again' }, { away: 'stop' }] satisfies RoomChange[]) assert.ok(!('away' in (await press(change))));
  await press({ away: 'again' }, { hasControls: true });
  assert.equal(held.route.looks, 0, 'a timer asks nothing before a press');
  await access.away({ name: 'other.example.ts.net' });
  assert.deepEqual([access.status().away, held.route.starts], [{ state: 'ask', name: NAME }, []]);
  const pressed = await press({ away: { name: NAME } }, { hasControls: true });
  assert.deepEqual(pressed.away, { state: 'up', name: NAME, link: `https://${NAME}:${access.listening()!.port}/`, code: access.joinCode('tailscale') });

  const { looks: seen } = held.route;
  await press({ away: 'again' }, { hasControls: true });
  assert.equal(held.route.looks, seen + 1, 'the timer of an open page looks');

  held.route.name = 'renamed.example.ts.net';
  assert.deepEqual((await press({ away: 'look' }, { hasControls: true })).away, { state: 'ask', name: held.route.name });
  assert.deepEqual(held.route.starts, [NAME]);
  await access.away({ name: NAME });
  assert.deepEqual(held.route.starts, [NAME], 'a yes to the old name');
  await access.away({ name: held.route.name });
  assert.deepEqual([held.route.starts, JSON.parse(readFileSync(join(folder, TAILSCALE_FILE), 'utf8'))], [[NAME, held.route.name], { name: held.route.name }]);

  await access.away('stop');
  const before = held.route.looks;
  await access.away('again');
  assert.deepEqual([held.route.looks, access.status().away], [before, undefined], 'the timer of another page brings nothing back');
  await access.away({ name: held.route.name });

  await access.off();
  const { looks } = held.route;
  await access.away('look');
  await access.away({ name: held.route.name });
  assert.deepEqual([held.route.looks, access.status().away], [looks, undefined], 'nothing runs while the room is off');
  await access.away('stop');
  assert.ok(!filesOf(folder).includes(TAILSCALE_FILE), 'it can be stopped with the room off');
});

// Holds incantation C189.
test('C189: where the room holds to one network, a restart opens the way over Tailscale alone, and opening the one at home cuts no phone of it', async () => {
  const first = await open(NETWORK);
  const maya = await (await first.device()).join('Maya');
  await joined(first.port, 'Omar', 'Pixel', {}, first.access.joinCode());
  first.access.close();

  let network: Network = await NETWORK.readNetwork();
  const { access, device } = await open({ ...NETWORK, readNetwork: async () => network, folder: first.folder, isOn: false });
  await until(() => access.status().away?.state === 'up', 'the way over Tailscale is open');
  const { isOn, isHomeWaiting, why, link, phones } = access.status();
  assert.deepEqual([isOn, isHomeWaiting, why, link, phones.map(({ person }) => person)], [true, true, undefined, undefined, ['Maya']]);
  const phone = await device();
  const line = await phone.socket(maya, (await phone.ask('/ticket', maya)).json.ticket);
  assert.equal(line.status, 101);
  const code = access.joinCode('tailscale');

  const press = switchOf(access);
  assert.equal((await press({ home: true })).isHomeWaiting, true, 'not from the frame of an app');
  network = { refused: 'unread' };
  const failed = await press({ home: true }, { hasControls: true });
  assert.deepEqual([failed.why, failed.isHomeWaiting, access.status().why], ['unread', true, undefined], 'it waits for another press, and this one hears why');
  assert.equal((await access.renew()).notices, undefined, 'nothing to renew before it opens');
  network = await NETWORK.readNetwork();
  await press({ home: true }, { hasControls: true });
  const opened = access.status();
  assert.deepEqual([opened.isHomeWaiting, typeof opened.link, access.joinCode('tailscale')], [undefined, 'string', code]);
  await joined(access.listening()!.port, 'Omar', 'Pixel', {}, access.joinCode());
  const heard = new Promise(done => (line.socket.on('pong', () => done('goes on')), line.socket.on('close', () => done('ended'))));
  line.socket.ping();
  assert.equal(await comes(heard, 'the line over Tailscale answers'), 'goes on');

  await access.away('stop');
  access.close();
  const last = await open({ ...NETWORK, folder: first.folder, isOn: false });
  assert.equal(last.access.status().isOn, false, 'without Tailscale chosen a restart ends the room');
});

// Holds incantation C187.
test('C187: a phone that stops the way it came by gets its answer first, and one at home stops it at once', async () => {
  const { access, port, device } = await open();
  await (await device()).join();
  await joined(port, 'Omar', 'Pixel', {}, access.joinCode());
  const idOf = (over: string) => access.status().phones.find(({ way }) => (way === 'tailscale') === (over === 'tailscale'))!.id;
  const later: (() => unknown)[] = [];
  const asPhone = (phone: string) => ({ hasControls: true, after: (act: () => unknown) => void later.push(act), phone });
  const press = switchOf(access);
  assert.equal((await press({ away: 'stop' }, asPhone(idOf('tailscale')))).isOn, true);
  assert.deepEqual([later.length, access.status().away?.state], [1, 'up'], 'the answer is not out yet');
  await later[0]!();
  assert.equal(access.status().away, undefined);
  await access.away({ name: NAME });
  assert.ok(!('away' in (await press({ away: 'stop' }, asPhone(idOf('home'))))));
  assert.equal(later.length, 1);
});

// Holds incantation C190.
test('C190: the Tailscale name and its consent link are in no answer but to on, link and a page in a browser, in no log line, and in two files', async () => {
  const { access, folder, counted, device } = await open();
  await (await device()).join();
  const calls = openPhoneCalls(access, () => true, (what, problem) => void counted.push(`${what} ${problem}`));
  const said = async (phone: object) => (await calls.call({ client: 'claude-code' } as Caller, { phone, config: ownConfig() }, {}) as { text: string }).text;
  for (const act of ['on', 'link']) {
    const { away } = JSON.parse(await said({ [act]: true }));
    assert.deepEqual(away, { state: 'up', name: NAME, link: access.status().away!.link, code: access.joinCode('tailscale') }, act);
  }
  const holding = filesOf(folder).filter(file => holds(readFileSync(join(folder, file), 'utf8'), NAME));
  assert.deepEqual(holding, [TAILSCALE_FILE, 'phones.json']);
  const answers = [await said({ status: true }), await said({ renew: true }), await said({ disconnect: { id: access.status().phones[0]!.id } })];
  assert.deepEqual(access.status().phones, []);
  answers.push(await said({ off: true }));
  await access.on();
  const erased = await said({ erase: true });
  assert.deepEqual(JSON.parse(erased).away, { state: 'up' }, 'what stays public once was there');
  for (const text of [...answers, erased, ...counted]) assert.ok(!holds(text, 'ts.net'), text);
  assert.ok(!filesOf(folder).includes(TAILSCALE_FILE));
  assert.ok(!(JSON.parse(await said({ erase: true })) as object).hasOwnProperty('away'), 'nobody had said yes');

  // The file that says to the chat that the room is open.
  const home = join(folder, 'home');
  const shown = () => readFileSync(join(home, '.grimoire', 'incantation', 'run', 'network'), 'utf8');
  const away: Away = { state: 'up', name: NAME };
  writePhoneFile(home, { isOn: true, phones: [], away: { ...away, link: `https://${NAME}:1/` } });
  assert.equal(shown(), '{"away":true}');
  writePhoneFile(home, { isOn: true, phones: [], away: { state: 'starting' } });
  assert.equal(shown(), '{}');

  // Before the link a frame gets the state alone, whatever a person has to do.
  for (const away of [{ state: 'enable', enable: 'https://login.tailscale.com/f/serve?node=n' }, { state: 'rights', command: 'sudo tailscale set --operator=maya' }, { state: 'ask', name: NAME }] satisfies Away[]) {
    const press = switchOf({ ...access, status: () => ({ isOn: true, phones: [], away }) });
    assert.deepEqual((await press({})).away, { state: away.state });
    assert.deepEqual((await press({}, { hasControls: true })).away, away);
  }
});

// Holds incantation C192.
test("C192: a second host that starts while the first holds the room leaves the first one's route alone", async () => {
  const first = await open();
  const left = join(first.folder, 'tailscale-child.json');
  writeFileSync(left, '{}');
  const second = await open({ folder: first.folder, isOn: false });
  assert.equal((await second.access.on()).why, 'host');
  await second.access.away({ name: NAME });
  await second.access.away('stop');
  second.access.close();
  assert.deepEqual([second.held.route.starts, second.held.route.looks, first.held.route.stops], [[], 0, 0]);
  assert.ok(existsSync(left) && existsSync(join(first.folder, TAILSCALE_FILE)));
  assert.equal(first.access.status().away?.state, 'up');
  await first.access.off();
  first.access.close();
  await open({ folder: first.folder, isOn: false });
  await until(() => !existsSync(left), 'a host alone ends what a killed one left');
});

// Holds incantation C192.
test("C192: a host that runs already takes up the other host's yes and its stop when it turns the room on", async () => {
  const one = await open({ isChosen: false });
  await one.access.off();
  const two = await open({ folder: one.folder });
  await two.access.off();
  await one.access.on();
  await until(() => one.access.status().away?.state === 'up', "the other host's yes counts");
  await one.access.off();
  await two.access.away('stop');
  await one.access.on();
  assert.deepEqual([one.access.status().away, one.held.route.starts], [undefined, [NAME]]);
  await one.access.off();

  await two.access.on();
  await two.access.away({ name: NAME });
  await two.access.off();
  assert.ok((await one.access.erase()).away, 'what this host never saw stays public too');
});

// Holds incantation C189.
test('C189: a stop in the voice server ends the kept switch too, so a later yes there brings back no room that was turned off', async () => {
  const service = { ...NETWORK, keepsSwitch: true };
  const voice = { ...NETWORK, keepsSwitch: false };
  const first = await open(service);
  assert.ok(existsSync(join(first.folder, 'phone.on')));
  first.access.close();
  const other = await open({ ...voice, folder: first.folder });
  await other.access.away('stop');
  assert.ok(!existsSync(join(first.folder, 'phone.on')));
  await other.access.away({ name: NAME });
  other.access.close();
  assert.equal((await open({ ...service, folder: first.folder, isOn: false })).access.status().isOn, false);
});

test('GRIM-505: a choice that cannot be deleted or saved leaves the way as it was, and the next press works', async () => {
  const { access, folder, device, held } = await open();
  const file = join(folder, TAILSCALE_FILE);
  // A folder there stands for a file that another program holds.
  const hold = () => (rmSync(file, { force: true }), mkdirSync(join(file, 'held'), { recursive: true }));
  hold();
  await assert.rejects(access.away('stop'));
  rmSync(file, { recursive: true });
  await access.away('stop');
  hold();
  await assert.rejects(access.away({ name: NAME }));
  const { length } = held.route.starts;
  await access.on();
  assert.deepEqual([held.route.starts.length, access.status().away?.state], [length, 'ask'], 'a yes that is not kept opens nothing');
  rmSync(file, { recursive: true });
  await access.away({ name: NAME });
  const phone = await device();
  assert.equal((await phone.ask('/ticket', await phone.join())).status, 200);
});
