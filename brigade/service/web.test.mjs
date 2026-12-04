// The local web server that signs one page in (docs/spec/0021-brigade-panel-browser.md, S3),
// on a service of its own and over real connections. The claim numbers are the spec's S12.
// A stand-in takes the place of the program that opens the browser, and the last test runs the
// page in a real Chrome.

import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { DEFAULTS } from './names.ts';
import { startService } from './service.ts';
import { connect } from './stand-in.mjs';
import { WEB_SAYS } from './words.ts';

const WINDOWS = process.platform === 'win32';
/** The connection was refused or cut, so no answer came. */
const UNCONNECTED = { code: /^ECONN/ };
const LIMIT = { timeout: 60000 };
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const LEAD = '0b8f2c1e-0000-4000-8000-000000000001';

const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'gbw-')));
const systemRoot = process.env.SystemRoot;
process.env.SystemRoot ??= 'C:\\Windows';
const services = [];
let places = 0;

afterEach(() => Promise.all(services.splice(0).map(service => service.close())));

after(() => {
  if (systemRoot === undefined) delete process.env.SystemRoot;
  rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

const EXITS_1 = [process.execPath, ['-e', 'process.exit(1)']];

/** A service whose opener is `program`, and the links that one was given. With `answer` null its page is answered by the panel. */
async function serve({ answer = async () => ({}), program = EXITS_1, platform = 'win32', settings = {} } = {}) {
  const folder = join(work, String(places++));
  const at = { folder, address: WINDOWS ? `\\\\.\\pipe\\grimoire-brigade-web-${process.pid}-${places}` : join(folder, 's') };
  mkdirSync(folder);
  const opened = [];
  const start = (path, args, options) => {
    opened.push({ path, args, options });
    return spawn(program[0], program[1] ?? args, options);
  };
  const service = await startService({ place: at, version: '0.0.1', settings: { ...DEFAULTS, ...settings }, web: { platform, start, ...(answer ? { answer } : {}) } });
  services.push(service);
  const open = () => service.web.open(LEAD);
  return {
    at, service, opened, open,
    /** Makes a link, and answers its port and its code. */
    async link() {
      assert.equal(await open(), 'opened');
      return partsOf(opened.at(-1));
    },
  };
}

function partsOf({ args }) {
  const { port, hash } = new URL(args[0]);
  return { port: Number(port), code: hash.slice(1) };
}

/** One request, as the page makes it but for what is given. A header that is undefined is left out. Each answer has the headers that every answer has. */
function ask(port, path, { method = 'POST', headers = {}, body = '{}', token } = {}) {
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
  return new Promise((done, failed) => {
    const request = http.request({ host: '127.0.0.1', port, method, path, headers: given, setHost: false, agent: false }, async response => {
      let text = '';
      try {
        for await (const part of response.setEncoding('utf8')) text += part;
        const { headers } = response;
        assert.equal(Object.keys(headers).some(name => name.startsWith('access-control-') || name === 'set-cookie'), false);
        assert.deepEqual(
          ['cache-control', 'x-content-type-options', 'referrer-policy', 'cross-origin-opener-policy', 'cross-origin-resource-policy'].map(name => headers[name]),
          ['no-store', 'nosniff', 'no-referrer', 'same-origin', 'same-origin'],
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

async function signIn({ port, code }) {
  const { status, text } = await ask(port, '/sign-in', { body: JSON.stringify({ code }) });
  assert.equal(status, 200);
  return JSON.parse(text);
}

async function says(status, text, asked) {
  const answer = await asked;
  assert.deepEqual([answer.status, answer.text], [status, text]);
}

const takes = (port, host = '127.0.0.1') =>
  new Promise(done => {
    const socket = net.connect(port, host, () => (socket.destroy(), done(true)));
    socket.on('error', () => done(false));
  });

async function closes(port) {
  for (const end = Date.now() + 10000; Date.now() < end; await sleep(50)) if (!(await takes(port))) return;
  assert.fail('the port is still open');
}

/** Waits until this process listens on so many network ports. A pipe is none. */
async function listensOn(ports) {
  const listening = () => process.getActiveResourcesInfo().filter(kind => kind === 'TCPServerWrap').length;
  for (const end = Date.now() + 2000; listening() !== ports && Date.now() < end; ) await sleep(20);
  assert.equal(listening(), ports);
}

/** A connection that sends nothing. `ended` is for its end. */
async function hold(port) {
  const socket = net.connect(port, '127.0.0.1');
  const ended = new Promise(done => socket.on('close', done));
  socket.on('error', () => {});
  await new Promise(done => socket.on('connect', done));
  return { socket, ended };
}

const soon = wanted => Promise.race([wanted, sleep(3000, undefined, { ref: false }).then(() => assert.fail('it took over 3 seconds'))]);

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
  await service.close();
  assert.equal(await late, 'failed');
  assert.equal(await takes(last.port), false, 'the service ended');
  assert.equal(await open(), 'failed');
  await listensOn(0);
});

test('claim 2: a code signs in one page, once, within 60 seconds', async t => {
  const { link } = await serve();
  const first = await link();
  for (const body of ['{"code":"wrong"}', '{}', '{"code":["a"]}', 'null', 'no JSON']) await says(401, 'ended', ask(first.port, '/sign-in', { body }));
  const { token, lead } = await signIn(first);
  assert.equal(lead, LEAD);
  assert.match(first.code, /^[\w-]{43}$/);
  assert.match(token, /^[\w-]{43}$/);
  assert.notEqual(token, first.code);
  await says(401, 'used', ask(first.port, '/sign-in', { body: JSON.stringify({ code: first.code }) }));
  await says(200, '{}', ask(first.port, '/call', { token }));

  // The clock alone moves, as when the computer slept: its timers are then late.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const old = await link();
  t.mock.timers.tick(MINUTE);
  await says(401, 'ended', ask(old.port, '/sign-in', { body: JSON.stringify({ code: old.code }) }));
});

test('claim 2: a new link ends the page before it, its connections and its port, also when all of them are held open', LIMIT, async () => {
  const { link, open, opened } = await serve();
  const before = await link();
  const { token } = await signIn(before);
  await sleep(100);
  const held = [];
  for (let i = 0; i < 31; i++) held.push(await hold(before.port));
  await says(200, '{}', ask(before.port, '/call', { token }));
  await sleep(100);
  held.push(await hold(before.port));
  await assert.rejects(ask(before.port, '/call', { token }), UNCONNECTED, 'a 33rd connection is closed');

  const next = await link();
  // Long before they would be cut off for sending nothing.
  await soon(Promise.all(held.map(({ ended }) => ended)));
  assert.notEqual(next.port, before.port);
  assert.equal(await takes(before.port), false);
  await says(401, 'ended', ask(next.port, '/call', { token }));
  await says(401, 'ended', ask(next.port, '/sign-in', { body: JSON.stringify({ code: before.code }) }));
  await signIn(next);

  // Of two links made at once, one is left.
  await Promise.all([open(), open()]);
  await listensOn(1);
  const left = await Promise.all(opened.slice(-2).map(one => takes(partsOf(one).port)));
  assert.equal(left.filter(Boolean).length, 1);
});

test('claim 6: a connection carries one request, so none is left waiting behind an answer that nobody takes', LIMIT, async () => {
  const releases = [];
  const { service, link } = await serve({ answer: () => new Promise(done => releases.push(done)) });
  const { port, code } = await link();
  const { token } = await signIn({ port, code });
  const request = path => `POST ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: http://127.0.0.1:${port}\r\nContent-Type: application/json\r\nAuthorization: Bearer ${token}\r\nContent-Length: 2\r\n\r\n{}`;
  const unknown = request('/call').replace('Origin', 'Expect: x\r\nOrigin');
  for (const sent of [request('/call') + request('/call'), request('/call') + request('/sign-out'), unknown]) {
    const { socket, ended } = await hold(port);
    socket.write(sent);
    // Before the first has its answer.
    await soon(ended);
  }
  for (const release of releases) release({});
  await sleep(100);
  assert.equal(service.web.answering(), 0);
  // The second one was not done.
  assert.equal(await takes(port), true);
});

test('S3.3: a request that has not arrived after 10 seconds is cut off', LIMIT, async () => {
  const { link } = await serve();
  const { port } = await link();
  const begun = Date.now();
  const silent = await hold(port);
  const half = ask(port, '/sign-in', { headers: { 'Content-Length': 100 } });
  await Promise.all([silent.ended, assert.rejects(half, UNCONNECTED)]);
  const took = Date.now() - begun;
  assert.ok(took >= 9000, `${took} ms`);
});

/** The name and text of every file in a folder. */
const filesIn = folder =>
  readdirSync(folder, { recursive: true }).filter(name => statSync(join(folder, name)).isFile()).map(name => `${name}\n${readFileSync(join(folder, name), 'utf8')}`).join('\n');

function hasNone(text, { port, code }, token = code) {
  for (const secret of [code, token, '127.0.0.1']) assert.equal(text.includes(secret), false, secret);
  assert.doesNotMatch(text, new RegExp(`\\b${port}\\b`));
}

test('claim 3: no code, token, port or address is on the pipe or in a file, over a whole run with failures in it', async () => {
  const answer = async body => {
    if (body.fails) throw new Error(body.fails);
    return body;
  };
  const { at, opened, link } = await serve({ answer });
  const lead = await connect(at, { folder: work });
  const heard = [];
  const listen = async () => {
    heard.push(JSON.stringify([await lead.ask('initialize', { clientInfo: { name: 'test' } }), await lead.ask('tools/list'), await lead.call('status')]), filesIn(at.folder));
  };

  await listen();
  const made = await link();
  await listen();
  const { token } = await signIn(made);
  const address = `http://127.0.0.1:${made.port}/#${made.code}`;
  await says(200, '{"a":1}', ask(made.port, '/call', { token, body: '{"a":1}' }));
  await says(500, '', ask(made.port, '/call', { token, body: JSON.stringify({ fails: `${address} ${token}` }) }));
  await listen();
  await says(204, '', ask(made.port, '/sign-out', { token }));
  await listen();

  assert.match(readFileSync(join(at.folder, 'service.log'), 'utf8'), /"what":"page call"/, 'the failure is in the log');
  hasNone(heard.join('\n'), made, token);
  assert.equal(opened.length, 1);
  await lead.close();
});

test('claim 3: the opener is explorer.exe by its full path, with the address as its one argument, no shell and seven variables', async () => {
  const { at, opened, link } = await serve();
  const { port, code } = await link();
  const [{ path, args, options }] = opened;
  assert.equal(path, `${process.env.SystemRoot}\\explorer.exe`);
  assert.deepEqual(args, [`http://127.0.0.1:${port}/#${code}`]);
  assert.equal(options.shell ?? false, false);
  assert.equal(options.cwd, at.folder);
  assert.equal(options.timeout, 15000);
  assert.deepEqual(Object.keys(options.env).sort(), ['APPDATA', 'LOCALAPPDATA', 'SystemDrive', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE']);
});

test('claim 3: an opener that exits 1 or still runs has opened it, one that cannot be started has not, and off Windows no link is made', async () => {
  const opens = 'Opened the Brigade panel in your browser.';
  for (const [program, platform, said, links, ports] of [
    [EXITS_1, 'win32', opens, 1, 1],
    [[process.execPath, ['-e', 'setTimeout(() => {}, 3000)']], 'win32', opens, 1, 1],
    // Nobody has that link, so it does not wait.
    [[join(work, 'none.exe')], 'win32', 'The browser could not be opened on this machine.', 1, 0],
    [EXITS_1, 'linux', 'The browser panel works on Windows only for now.', 0, 0],
    [EXITS_1, 'darwin', 'The browser panel works on Windows only for now.', 0, 0],
  ]) {
    const { at, service, opened, open } = await serve({ program, platform });
    assert.deepEqual([WEB_SAYS[await open()], opened.length], [said, links]);
    await listensOn(ports);
    if (links > ports) {
      // The problem has the address in it.
      assert.match(readFileSync(join(at.folder, 'service.log'), 'utf8'), /"what":"browser"/);
      hasNone(filesIn(at.folder), partsOf(opened[0]));
    }
    await service.close();
  }
});

test('claim 4: a request that no page of this server makes is refused with an empty body, with a right token too', async () => {
  let calls = 0;
  const { link } = await serve({ answer: async () => ({ calls: ++calls }) });
  const made = await link();
  const { port } = made;
  const { token } = await signIn(made);
  const large = length => JSON.stringify({ a: 'a'.repeat(length - 8) });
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
  ]) {
    const answer = await ask(port, path, { token, ...options });
    assert.deepEqual([answer.status, answer.text], [status, ''], `${path} ${JSON.stringify(options).slice(0, 80)}`);
  }
  for (const headers of [{}, { Authorization: token }, { Authorization: `Bearer ${made.code}` }, { Authorization: 'Bearer ' }]) {
    await says(401, 'ended', ask(port, '/call', { headers }));
  }
  await says(401, 'ended', ask(port, '/sign-out'));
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

test('claim 5: a token ends at sign-out, and 12 hours after its sign-in although it was used all the time', async t => {
  const { link } = await serve();
  const out = await link();
  const first = await signIn(out);
  await says(204, '', ask(out.port, '/sign-out', { token: first.token }));
  await assert.rejects(ask(out.port, '/call', { token: first.token }), UNCONNECTED);

  for (const apis of [['setTimeout', 'Date'], ['Date']]) {
    t.mock.timers.enable({ apis, now: Date.now() });
    const made = await link();
    const { token } = await signIn(made);
    for (let hour = 1; hour < 12; hour++) {
      t.mock.timers.tick(HOUR);
      await says(200, '{}', ask(made.port, '/call', { token }));
    }
    t.mock.timers.tick(HOUR);
    if (apis.includes('setTimeout')) await assert.rejects(ask(made.port, '/call', { token }), UNCONNECTED);
    // With late timers the first call is refused, and that ends the port.
    else await says(401, 'ended', ask(made.port, '/call', { token }));
    t.mock.timers.reset();
    await closes(made.port);
  }
});

test('claim 6: a signed-in page neither keeps the service alive nor holds up a restart', LIMIT, async () => {
  const idle = await serve({ settings: { idleExitMs: 500 } });
  const made = await idle.link();
  const { token } = await signIn(made);
  let ended;
  idle.service.done.then(why => (ended = why));
  for (const end = Date.now() + 10000; !ended && Date.now() < end; await sleep(50)) await ask(made.port, '/call', { token }).catch(() => {});
  assert.equal(ended, 'idle');

  const old = await serve();
  await signIn(await old.link());
  const newer = await connect(old.at, { folder: work });
  newer.restart();
  assert.equal(await old.service.done, 'restart');
});

test('claim 6: a call from the page that is being answered holds up a restart, and is answered whole', LIMIT, async () => {
  // Longer than a connection takes at once, so a service that ends too early cuts it.
  const long = 'a'.repeat(5 * 1024 * 1024);
  let release;
  const { at, service, link } = await serve({ answer: () => new Promise(done => (release = () => done({ long }))) });
  const made = await link();
  const { token } = await signIn(made);
  const call = ask(made.port, '/call', { token });
  while (!release) await sleep(10);
  let ended;
  service.done.then(why => (ended = why));
  const newer = await connect(at, { folder: work });
  newer.restart();
  await sleep(500);
  assert.equal(ended, undefined);
  assert.equal(newer.told.at(-1), 'waits');
  release();
  assert.equal(JSON.parse((await call).text).long, long);
  assert.equal(await service.done, 'restart');
});

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const chrome = CHROMES.find(path => path && existsSync(path));

/** A headless Chrome, driven over its own debugging connection. Answers what opens a tab. */
async function browser(t) {
  // One of its own, for Chrome leaves the file with its port behind.
  const profile = mkdtempSync(join(work, 'profile-'));
  assert.ok(chrome, 'the runner has a Chrome');
  const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const gone = new Promise(done => child.once('exit', done));
  t.after(() => (child.kill(), gone));
  const portFile = join(profile, 'DevToolsActivePort');
  let lines = [];
  for (const end = Date.now() + 30000; !lines[1] && Date.now() < end; await sleep(100)) {
    try {
      lines = readFileSync(portFile, 'utf8').split('\n');
    } catch {
      // It is not there yet, or Chrome is still writing it.
    }
  }
  const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await new Promise((done, failed) => ((socket.onopen = done), (socket.onerror = failed)));
  let last = 0;
  const tell = (method, params = {}, sessionId) =>
    new Promise(done => {
      const id = ++last;
      socket.addEventListener('message', function hear({ data }) {
        const message = JSON.parse(data);
        if (message.id !== id) return;
        socket.removeEventListener('message', hear);
        done(message.result ?? {});
      });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return async url => {
    const { targetId } = await tell('Target.createTarget', { url });
    const { sessionId } = await tell('Target.attachToTarget', { targetId, flatten: true });
    const run = async expression => (await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.value;
    return {
      run,
      /** Waits until the page starts with these words, on however many lines. */
      async shows(wanted) {
        let text = '';
        for (const end = Date.now() + 10000; !text.startsWith(wanted) && Date.now() < end; await sleep(50)) text = ((await run('document.getElementById("panel")?.innerText')) ?? '').replace(/\s+/g, ' ').trim();
        assert.equal(text.slice(0, wanted.length), wanted);
      },
      /** The addresses of the frames in it that loaded. Chrome keeps one that it refused elsewhere. */
      frames: async () => ((await tell('Page.getFrameTree', {}, sessionId)).frameTree.childFrames ?? []).map(({ frame }) => frame.url),
      reload: () => tell('Page.reload', {}, sessionId),
      close: () => tell('Target.closeTarget', { targetId }),
    };
  };
}

const IN_CHROME = { ...LIMIT, skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' };
/** What the panel shows when the lead that asked has no open connection. */
const SIGNED_IN = 'No lead is open';

test('claim 7: in Chrome the page runs no script that is added to it, and a page of another origin can neither frame nor read it', IN_CHROME, async t => {
  const { link, opened } = await serve({ answer: null });
  const openTab = await browser(t);
  const { port } = await link();
  const tab = await openTab(opened.at(-1).args[0]);
  await tab.shows(SIGNED_IN);
  const add = "(() => { const added = document.createElement('script'); try { added.append('document.title = 1'); } catch {} document.body.append(added); return document.title; })()";
  assert.equal(await tab.run(add), 'Brigade');

  const page = `http://127.0.0.1:${port}/`;
  const serves = async body => {
    const server = http.createServer((_request, response) => response.end(body));
    t.after(() => (server.close(), server.closeAllConnections()));
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    return `http://127.0.0.1:${server.address().port}/`;
  };
  const plain = await serves('A page of a third origin, which any page may frame.');
  const origin = await serves(`<!doctype html><div id="panel">other</div><iframe src="${page}"></iframe><iframe src="${plain}"></iframe>`);
  const stranger = await openTab(origin);
  await stranger.shows('other');
  assert.equal(await stranger.run(add), '1', 'the control: without the policy it runs');
  await stranger.run("document.readyState === 'complete' || new Promise(done => addEventListener('load', done))");
  assert.deepEqual(await stranger.frames(), [plain]);
  const read = options => stranger.run(`fetch('${page}', ${JSON.stringify(options)}).then(answer => answer.text(), problem => problem.name)`);
  assert.deepEqual([await read({}), await read({ mode: 'no-cors' })], ['TypeError', 'TypeError']);
  assert.equal(await tab.run("fetch('/').then(answer => answer.status)"), 200, 'the control: it was there to read');
});

test('claim 5: in Chrome the page signs in, keeps nothing, and is signed out when its tab is loaded again or closed', IN_CHROME, async t => {
  const { link, opened } = await serve({ answer: null });
  const openTab = await browser(t);

  const first = await link();
  const address = opened.at(-1).args[0];
  const tab = await openTab(address);
  await tab.shows(SIGNED_IN);
  assert.equal(await tab.run('location.href'), `http://127.0.0.1:${first.port}/`);
  assert.deepEqual(await tab.run('(async () => [localStorage.length, sessionStorage.length, document.cookie, (await indexedDB.databases()).length, (await caches.keys()).length])()'), [0, 0, '', 0, 0]);

  const second = await openTab(address);
  await second.shows('This link was used already. If you did not just use it yourself, open the panel again from your lead: that ends the other page.');
  // A page that never signed in ends nobody else's.
  await second.close();
  await sleep(500);
  assert.equal(await takes(first.port), true);

  await tab.reload();
  await closes(first.port);

  const again = await link();
  const closed = await openTab(opened.at(-1).args[0]);
  await closed.shows(SIGNED_IN);
  await closed.close();
  await closes(again.port);

  const { port } = await link();
  const bare = await openTab(`http://127.0.0.1:${port}/`);
  await bare.shows('This page has ended. To go on, open the panel again from your lead.');
});
