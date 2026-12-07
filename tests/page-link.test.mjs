// The page link (spec 0024). The first half plays the page over HTTP and runs the real commands against
// the real server process. The second half is a headless Chrome on the real pages.
//
// Only the start of the browser is brought from here, so no test opens a window.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { subscribe } from 'node:diagnostics_channel';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { contractRender, exampleBox, renderer, root, run as runScript } from './helpers.mjs';

const work = mkdtempSync(join(tmpdir(), 'page-link-'));
// The link's folder is in the owner's own part of the disk. Here that part is a folder of this run.
process.env.LOCALAPPDATA = work;
process.env.HOME = work;
const base = process.platform === 'win32' ? join(work, 'page-link') : join(work, '.cache', 'page-link');
const { run, linked, serve } = await import('../skills/eagle-eye/lib/page-link.mjs');

const LIMIT = { timeout: 90_000 };
const MIB = 1024 * 1024;
const open = new Set();
let stopChrome;
after(async () => {
  for (const page of open) await run(['close', page, '--drop'], { out: () => {} });
  await stopChrome?.();
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

let pages = 0;
function newPage(html = '<!doctype html><title>t</title><h1>One</h1><button data-send>Send to your agent</button>') {
  const folder = join(work, 'pages', String(++pages));
  mkdirSync(folder, { recursive: true });
  const page = join(folder, 'a page.html');
  writeFileSync(page, html);
  open.add(page);
  return page;
}

/** Runs one command in this process. */
async function command(args, more = {}) {
  let text = '';
  const code = await run(args, { out: part => void (text += part), start: () => assert.fail('no browser is wanted here'), ...more });
  return { code, text };
}

/** One HTTP request, with any header, as a browser or another program could make it. */
const ask = (address, { method = 'GET', headers = {}, body } = {}) =>
  new Promise((done, failed) => {
    const url = new URL(address);
    const req = request({ host: '127.0.0.1', port: url.port, path: url.pathname, method, headers, agent: false }, async res => {
      let text = '';
      for await (const part of res) text += part;
      done({ status: res.statusCode, headers: res.headers, text });
    });
    req.on('error', failed);
    req.end(body);
  });

/** Plays a tab: loads the page from the address that the browser is started with, and listens to the stream. */
class Tab {
  heard = [];
  async load(address) {
    this.address = address;
    this.port = Number(new URL(address).port);
    this.page = await ask(address);
    await new Promise((done, failed) => {
      this.req = request(address + 'stream', { agent: false, headers: { 'sec-fetch-site': 'same-origin' } }, res => {
        assert.equal(res.statusCode, 200);
        let text = '';
        res.setEncoding('utf8').on('data', part => {
          text += part;
          const events = text.split('\n\n');
          text = events.pop();
          for (const event of events) {
            const message = JSON.parse(event.slice('data: '.length));
            this.heard.push(message);
            // What the real page does when it is told to load again.
            if (message.reload) void (this.req.destroy(), this.load(this.address));
          }
        });
        res.on('error', () => {});
        res.on('close', () => (this.ended = true));
        done();
      });
      this.req.on('error', failed);
      this.req.end();
    });
    this.req.removeAllListeners('error').on('error', () => {});
  }
  post(what, body, headers = {}) {
    return ask(this.address + what, { method: 'POST', headers: { origin: 'http://127.0.0.1:' + this.port, 'content-type': 'application/json', ...headers }, body });
  }
  send(text) {
    return this.post('send', JSON.stringify({ text }));
  }
}

/** Opens a page with a played tab. Answers the tab, and what the browser would have been started with. */
async function openTab(page) {
  const tab = new Tab();
  const started = [];
  const result = await command(['open', page], {
    start: address => {
      started.push(address);
      void tab.load(address);
    },
  });
  assert.equal(result.code, 0, result.text);
  return { tab, started, text: result.text };
}

const folderOf = page => {
  const own = readdirSync(base).filter(name => existsSync(join(base, name, 'link.json')) && JSON.parse(readFileSync(join(base, name, 'link.json'), 'utf8')).page === realpathSync.native(page));
  return own.length ? join(base, own[0]) : undefined;
};
const listens = port => new Promise(done => connect(port, '127.0.0.1').on('connect', function () { this.destroy(); done(true); }).on('error', () => done(false)));
async function until(what, check) {
  for (const end = Date.now() + 10_000; Date.now() < end; await sleep(25)) if (await check()) return;
  assert.fail('never: ' + what);
}

// --- the commands and the server ---

test('claims 1, 7 and 11: open shows the file, a second open loads a changed one in the same tab, the port is the same after a close, and close leaves nothing', LIMIT, async () => {
  const page = newPage();
  const before = readFileSync(page);
  const { tab, started } = await openTab(page);
  assert.equal(started.length, 1);
  assert.match(tab.page.text, /<h1>One<\/h1>/);
  assert.deepEqual(readFileSync(page), before, 'the link does not change the file');

  writeFileSync(page, '<!doctype html><title>t</title><h1>Two</h1>');
  const again = await command(['open', page]);
  assert.equal(again.code, 0, again.text);
  assert.match(tab.page.text, /<h1>Two<\/h1>/);

  const folder = folderOf(page);
  assert.ok(existsSync(folder));
  // A browser keeps a spare connection, and may use it for the next address. Only the next server may answer that.
  const spare = connect(tab.port, '127.0.0.1');
  const late = new Promise(done => { let text = ''; spare.setEncoding('utf8').on('data', part => (text += part)).on('error', () => {}).on('close', () => done(text)); });
  await new Promise(done => spare.on('connect', done));
  const waiting = command(['wait', page]);
  await until('the page is told that the agent listens', () => tab.heard.at(-1)?.listening === true);
  const closed = await command(['close', page]);
  spare.write(['GET /next/ HTTP/1.1', 'Host: 127.0.0.1:' + tab.port, '', ''].join('\r\n'));
  assert.equal(closed.code, 0, closed.text);
  assert.equal(await late, '', 'the ended server answers nothing');
  const ended = await waiting;
  assert.deepEqual([ended.code, /^The link has ended\./.test(ended.text)], [1, true], ended.text);
  assert.equal(await listens(tab.port), false);
  assert.equal(existsSync(folder), false);
  assert.equal(readFileSync(page, 'utf8'), '<!doctype html><title>t</title><h1>Two</h1>', 'nor does a close');
  await until('the tab is told', () => tab.heard.some(message => message.end) && tab.ended);

  const next = await openTab(page);
  assert.equal(next.tab.port, tab.port);
  assert.notEqual(next.tab.address, tab.address, 'the secret is new');
});

test('claim 2: a send ends a waiting wait, and sends with nobody waiting come one by one, in order, also when the server has ended', LIMIT, async () => {
  const page = newPage();
  const { tab } = await openTab(page);
  const waiting = command(['wait', page]);
  await until('the page is told that the agent listens', () => tab.heard.at(-1)?.listening === true);
  assert.deepEqual(JSON.parse((await tab.send('first\nline two')).text), { heard: true });
  const first = await waiting;
  assert.equal(first.code, 0);
  const [head, ...text] = first.text.trimEnd().split('\n');
  assert.match(head, /^Send 1, 14 bytes, 0 more waiting: /);
  assert.deepEqual(text, ['first', 'line two']);
  assert.equal(readFileSync(head.slice(head.indexOf(': ') + 2), 'utf8'), 'first\nline two');
  await until('the page is told that nobody waits', () => tab.heard.at(-1)?.listening === false);

  for (const part of ['second', 'third', 'fourth']) assert.deepEqual(JSON.parse((await tab.send(part)).text), { heard: false });
  assert.match((await command(['wait', page])).text, /^Send 2, 6 bytes, 2 more waiting: .*\nsecond\n$/);
  assert.match((await command(['wait', page, '--for', '1'])).text, /^Send 3, 5 bytes, 1 more waiting: .*\nthird\n$/);

  process.kill(JSON.parse(readFileSync(join(folderOf(page), 'link.json'), 'utf8')).pid);
  await until('the server has ended', async () => !(await listens(tab.port)));
  assert.match((await command(['close', page])).text, /^Not closed: 1 send /);
  assert.match((await command(['wait', page])).text, /^Send 4, 6 bytes, 0 more waiting: .*\nfourth\n$/);
  const none = await command(['wait', page]);
  assert.equal(none.code, 1);
  assert.match(none.text, /^The link has ended\.\nNEXT: Run open to start it again\.\n$/);
});

test('claim 2: what a send holds cannot pass for another line of the command, and a long one is only in its file', LIMIT, async () => {
  const page = newPage();
  const { tab } = await openTab(page);
  const tricky = 'a\u200bb\r\n\u001b[2Jc\u202e';
  await tab.send(tricky);
  const { text } = await command(['wait', page]);
  assert.equal(text.slice(text.indexOf('\n') + 1), 'a\\u200bb\\u000d\n\\u001b[2Jc\\u202e\n');
  assert.equal(readFileSync(/more waiting: (.*)\n/.exec(text)[1], 'utf8'), tricky);

  await tab.send('x'.repeat(8 * 1024));
  assert.ok((await command(['wait', page])).text.includes('xxx'));
  await tab.send('x'.repeat(8 * 1024 + 1));
  assert.ok(!(await command(['wait', page])).text.includes('xxx'));
});

test('claim 3: a wait that ended before it printed a send does not use it up', LIMIT, async () => {
  const page = newPage();
  const { tab } = await openTab(page);
  await tab.send('keep me');
  await assert.rejects(command(['wait', page], { out: () => Promise.reject(new Error('the pipe is gone')) }));
  assert.match((await command(['wait', page])).text, /\nkeep me\n$/);

  // A real process, killed while it waits.
  const child = spawn(process.execPath, [join(root, 'skills/eagle-eye/lib/page-link.mjs'), 'wait', page], { stdio: 'ignore' });
  await until('it waits', () => tab.heard.at(-1)?.listening === true);
  child.kill();
  await until('the page is told that nobody waits', () => tab.heard.at(-1)?.listening === false);
  assert.deepEqual(JSON.parse((await tab.send('and me')).text), { heard: false });
  assert.match((await command(['wait', page])).text, /\nand me\n$/);
});

test('claim 7: with a send that nobody took, close changes nothing until it is told to drop it', LIMIT, async () => {
  const page = newPage();
  const { tab } = await openTab(page);
  await tab.send('unread');
  const refused = await command(['close', page]);
  assert.equal(refused.code, 1);
  assert.match(refused.text, /^Not closed: 1 send was not handed over\.\nNEXT: [^\n]*--drop[^\n]*\n$/);
  assert.equal(await listens(tab.port), true);
  assert.match((await command(['wait', page])).text, /\nunread\n$/);
  await tab.send('unread too');
  assert.equal((await command(['close', page, '--drop'])).code, 0);
  assert.equal(await listens(tab.port), false);
});

test('claim 8: a wrong Host, a wrong Origin, a wrong secret and one byte over 1 MiB are refused, on both sides', LIMIT, async () => {
  const page = newPage();
  const { tab } = await openTab(page);
  const own = new URL(tab.address);
  const secret = own.pathname.split('/')[1];
  const json = { 'content-type': 'application/json' };
  const origin = own.origin;
  const agentAsks = (headers, body = '{"do":"reload"}') => ask(origin + '/agent', { method: 'POST', headers: { ...json, ...headers }, body });
  const bearer = { authorization: 'Bearer ' + secret };

  // The controls: the same requests with nothing wrong.
  assert.equal((await ask(tab.address)).status, 200);
  assert.equal((await tab.send('ok')).status, 200);
  assert.equal((await agentAsks(bearer)).status, 200);

  for (const host of ['localhost:' + own.port, '127.0.0.1', 'evil.example:' + own.port]) {
    assert.equal((await ask(tab.address, { headers: { host } })).status, 403, host);
    assert.equal((await tab.post('send', '{"text":"x"}', { host })).status, 403, host);
    assert.equal((await agentAsks({ ...bearer, host })).status, 403, host);
  }
  for (const wrong of ['null', 'http://localhost:' + own.port, 'http://127.0.0.1:1', 'https://evil.example']) assert.equal((await tab.post('send', '{"text":"x"}', { origin: wrong })).status, 403, wrong);
  assert.equal((await ask(tab.address + 'send', { method: 'POST', headers: json, body: '{"text":"x"}' })).status, 403, 'no Origin');
  assert.equal((await tab.post('send', '{"text":"x"}', { 'content-type': 'text/plain' })).status, 403, 'a form can send this type');
  for (const site of [undefined, 'cross-site', 'none']) assert.equal((await ask(tab.address + 'stream', { headers: site ? { 'sec-fetch-site': site } : {} })).status, 403, 'the stream for ' + site);
  for (const any of [origin, 'null']) assert.equal((await agentAsks({ ...bearer, origin: any })).status, 403, 'no browser is the agent');

  for (const wrong of ['', 'x'.repeat(secret.length)]) {
    assert.equal((await ask(origin + '/' + wrong + '/')).status, 403);
    assert.equal((await ask(origin + '/' + wrong + '/send', { method: 'POST', headers: { ...json, origin }, body: '{"text":"x"}' })).status, 403);
  }
  assert.equal((await agentAsks({})).status, 403);
  assert.equal((await agentAsks({ authorization: 'Bearer ' + 'x'.repeat(secret.length) })).status, 403);

  const filled = size => JSON.stringify({ text: 'x'.repeat(size - JSON.stringify({ text: '' }).length) });
  assert.equal((await tab.post('send', filled(MIB))).status, 200);
  assert.equal((await tab.post('send', filled(MIB + 1))).status, 413);
  const asked = size => JSON.stringify({ do: 'reload', more: 'x'.repeat(size - JSON.stringify({ do: 'reload', more: '' }).length) });
  assert.equal((await agentAsks(bearer, asked(MIB))).status, 200);
  assert.equal((await agentAsks(bearer, asked(MIB + 1))).status, 413);

  const kept = readdirSync(folderOf(page)).filter(name => name.startsWith('send-'));
  assert.equal(kept.length, 2, 'only the two good sends were kept');
});

test('claim 9: the secret is not in what a command prints', LIMIT, async () => {
  const page = newPage();
  const { tab, text } = await openTab(page);
  const secret = new URL(tab.address).pathname.split('/')[1];
  assert.match(secret, /^[0-9a-f]{64}$/);
  await tab.send('x');
  let printed = text;
  for (const args of [['open', page], ['wait', page], ['wait', page, '--for', '0.2'], ['close', page, '--drop']]) printed += (await command(args)).text;
  assert.ok(!printed.includes(secret));
});

test('claim 12: every copy of page-link.mjs in this repository is the same bytes', () => {
  const copies = readdirSync(join(root, 'skills'), { recursive: true }).filter(name => /(^|[\\/])page-link\.mjs$/.test(name));
  for (const own of [join('eagle-eye', 'lib', 'page-link.mjs'), join('contract', 'scripts', 'page-link.mjs')]) assert.ok(copies.includes(own), own);
  const digest = name => createHash('sha256').update(readFileSync(join(root, 'skills', name))).digest('hex');
  assert.deepEqual([...new Set(copies.map(digest))].length, 1, copies.join());
});

// --- in a real browser ---

const CHROMES = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const chrome = CHROMES.find(path => path && existsSync(path));
const IN_CHROME = { ...LIMIT, skip: chrome === undefined && !process.env.GITHUB_ACTIONS && 'no Chrome here' };

/** One headless Chrome for the file, driven over its own debugging connection. */
let starting;
async function browser() {
  assert.ok(chrome, 'the runner has a Chrome');
  return (starting ??= (async () => {
    const profile = join(work, 'profile');
    const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
    const gone = new Promise(done => child.once('exit', done));
    stopChrome = () => (child.kill(), gone);
    let lines = [];
    for (const end = Date.now() + 30_000; !lines[1] && Date.now() < end; await sleep(100)) {
      try {
        lines = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n');
      } catch {
        // It is not there yet, or Chrome is still writing it.
      }
    }
    const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
    await new Promise((done, failed) => ((socket.onopen = done), (socket.onerror = failed)));
    let last = 0;
    const asked = new Map();
    const events = [];
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) asked.get(message.id)?.(message.result ?? {});
      else events.push(message);
    });
    const tell = (method, params = {}, sessionId) => new Promise(done => (asked.set(++last, done), socket.send(JSON.stringify({ id: last, method, params, sessionId }))));
    return async url => {
      const { targetId } = await tell('Target.createTarget', { url });
      const { sessionId } = await tell('Target.attachToTarget', { targetId, flatten: true });
      await tell('Network.enable', {}, sessionId);
      const js = async (expression, userGesture = false) => {
        const answer = await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture }, sessionId);
        assert.equal(answer.exceptionDetails, undefined, JSON.stringify(answer.exceptionDetails));
        return answer.result?.value;
      };
      return {
        js,
        reload: () => tell('Page.reload', {}, sessionId),
        /** The keys of a person, to whatever has the focus. */
        type: text => tell('Input.insertText', { text }, sessionId),
        requests: () => events.filter(event => event.sessionId === sessionId && event.method === 'Network.requestWillBeSent').map(event => event.params.request.url),
        /** A real press by a person, on the middle of what the selector finds. */
        async click(selector) {
          const at = await js(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.scrollIntoView({ block: 'center' }); const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
          for (const type of ['mousePressed', 'mouseReleased']) await tell('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 }, sessionId);
        },
      };
    };
  })());
}

/** Opens a page in Chrome at the address that the command starts the browser with. */
async function openChrome(page) {
  const newTab = await browser();
  let tab;
  const result = await command(['open', page], { start: async address => void (tab = await newTab(address)) });
  assert.equal(result.code, 0, result.text);
  return tab;
}

const eagleEye = () => {
  const page = newPage();
  const made = runScript(renderer, [exampleBox, '--out', page]);
  assert.equal(made.code, 0, made.stderr);
  return page;
};
const CORNER = `document.querySelector('[data-page-link]').textContent`;

test('claims 4, 5 and 6, on eagle-eye: the agent reads and works the page, cannot send, and the picks are in the tab and not in the address', IN_CHROME, async () => {
  const page = eagleEye();
  const tab = await openChrome(page);

  const seen = await command(['read', page]);
  assert.equal(seen.code, 0);
  assert.match(seen.text, /^\[tab, selected\] Findings$/m);
  assert.match(seen.text, /^\[tab\] Sheet$/m);
  assert.match(seen.text, /^# /m);

  const pressed = await command(['press', page, 'sheet']);
  assert.equal(pressed.code, 0, pressed.text);
  assert.match(pressed.text, /^Pressed “Sheet”\.\n/);
  assert.match(pressed.text, /^\[tab, selected\] Sheet$/m, 'it prints the lines that are new');
  assert.doesNotMatch(pressed.text, /Coach: off/, 'and not the others');
  assert.equal(await tab.js(CORNER), 'Your agent pressed “Sheet”.');

  const box = JSON.parse(readFileSync(exampleBox, 'utf8'));
  const other = box.dims.flatMap(row => row.opts).find(option => !option.chosen && box.dims.flatMap(row => row.opts).filter(o => o.short.toLowerCase().includes(option.short.toLowerCase())).length === 1);
  assert.equal((await command(['press', page, other.short])).code, 0);
  const picked = `eagle-eye: ${other.id}`;
  const code = `document.getElementById('restoreCode').textContent`;

  const refused = await command(['press', page, 'Send to your agent']);
  assert.equal(refused.code, 1);
  assert.match(refused.text, /their own button/);
  assert.equal((await command(['wait', page, '--for', '0.5'])).text, 'nothing yet\n');

  const address = await tab.js('location.href');
  assert.match(address, /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}\/$/);
  await tab.reload();
  await until('the page is linked again', async () => (await command(['press', page, 'Restore code'])).code === 0);
  assert.equal(await tab.js(code), picked);
  assert.equal(await tab.js('location.href'), address);

  const waiting = command(['wait', page]);
  await until('the page says that the agent listens', async () => (await tab.js(CORNER)) === 'Your agent is listening.');
  await tab.click('[data-send]');
  const { text } = await waiting;
  assert.match(text, new RegExp('^Send 1, \\d+ bytes, 0 more waiting: .*\n## eagle-eye · '));
  assert.ok(text.includes('Restore code: `' + picked + '`'));
  await until('the page says so', async () => (await tab.js(CORNER)) === 'Sent to your agent.');
  await tab.click('[data-send]');
  await until('the page says so', async () => (await tab.js(CORNER)) === 'Kept for your agent. Tell it "sent" in the chat.');
});

const FORM = `<!doctype html><title>form</title>
<h2>A form</h2>
<p>Some <b>text</b>, and <span style="display:none">not this</span>more.</p>
<label>Your name <input id="name"></label>
<div style="height:3000px"></div>
<label for="long">Notes</label><textarea id="long"></textarea>
<label>Secret word <input type="password" value="hunter2"></label>
<label>Count <input type="number" id="count" value="3"></label>
<label>Add a tag <input id="tag"></label><p id="tags">Tags:</p>
<label>Colour <select id="colour"><option>Red</option><option>Dark blue</option><option>Light blue</option></select></label>
<label><input type="checkbox" id="tick"> Tell me more</label>
<button>Go\u200bing</button><button>Pick</button><button id="second">Pick</button><button disabled>Off</button>
<button data-send>Send to your agent</button>
<script>
window.pressed = [];
document.addEventListener('click', event => event.target.tagName === 'BUTTON' && pressed.push(event.target.id || event.target.textContent));
window.changed = [];
tag.addEventListener('change', () => { tags.textContent += ' ' + tag.value; tag.value = ''; });
for (const type of ['input', 'change']) document.addEventListener(type, event => changed.push(type + ' ' + event.target.id));
</script>`;

test('claim 4, on a page with every kind of control: an unclear name changes nothing and prints the matches, and an invisible character is an escape', IN_CHROME, async () => {
  const page = newPage(FORM);
  const tab = await openChrome(page);
  const { text } = await command(['read', page]);
  assert.deepEqual(text.trimEnd().split('\n'), [
    '## A form',
    'Some text, and more.',
    '[field] Your name: (empty)',
    '[field] Notes: (empty)',
    '[field] Secret word: (hidden)',
    '[field] Count: 3',
    '[field] Add a tag: (empty)',
    'Tags:',
    '[list] Colour: Red (of: Red | Dark blue | Light blue)',
    '[checkbox, not ticked] Tell me more',
    '[button] Go\\u200bing',
    '[button] Pick #1',
    '[button] Pick #2',
    '[button, disabled] Off',
    '[button, only for the person] Send to your agent',
  ]);

  const unclear = await command(['press', page, 'Pick']);
  assert.deepEqual([unclear.code, unclear.text], [1, '2 controls match “Pick”. Nothing was done. They are:\n1. [button] Pick\n2. [button] Pick\nNEXT: Say which with --nth and its number.\n']);
  const blue = await command(['pick', page, 'Colour', 'blue']);
  assert.deepEqual([blue.code, blue.text], [1, '2 options match “blue”. Nothing was done. They are:\n1. Dark blue\n2. Light blue\nNEXT: Pick it again with more of the name.\n']);
  for (const [args, why] of [[['press', page, 'nowhere'], /Nothing .* “nowhere”/], [['press', page, 'Off'], /disabled/]]) {
    const result = await command(args);
    assert.equal(result.code, 1);
    assert.match(result.text, why);
    assert.match(result.text, /\nNEXT: [^\n]+\.\n$/, 'a refusal ends with its next step');
  }
  assert.deepEqual(await tab.js('[pressed, changed]'), [[], []]);

  assert.equal((await command(['press', page, 'Pick', '--nth', '2'])).code, 0);
  assert.equal((await command(['press', page, 'Go\\u200bing'])).code, 0);
  assert.equal((await command(['pick', page, 'colour', 'dark'])).text, 'Picked “Dark blue” in “Colour”.\n[list] Colour: Dark blue (of: Red | Dark blue | Light blue)\n');
  assert.equal((await command(['pick', page, 'Tell me more'])).text, 'Ticked “Tell me more”.\n[checkbox, ticked] Tell me more\n');
  const typed = 'It\'s "$HOME" `x`\n{"a": 1}';
  assert.equal((await command(['fill', page, 'Notes', '-'], { input: async () => typed + '\n' })).code, 0);
  const inView = `(box => box.top >= 0 && box.bottom <= innerHeight)(long.getBoundingClientRect())`;
  assert.equal(await tab.js(inView), false);
  assert.equal((await command(['scroll', page, 'Notes'])).code, 0);
  assert.equal(await tab.js(inView), true);
  assert.deepEqual(await tab.js('[pressed, changed, long.value]'), [['second', 'Go\u200bing'], ['input colour', 'change colour', 'input tick', 'change tick', 'input long', 'change long'], typed]);

  // This page takes the text and empties its field, and that is no refusal.
  const tagged = await command(['fill', page, 'Add a tag', '-'], { input: async () => 'milk' });
  assert.deepEqual([tagged.code, tagged.text], [0, 'Filled in “Add a tag”.\nTags: milk\n']);
  // A field that drops the text is one, and the person is told that it is empty now.
  const dropped = await command(['fill', page, 'Count', '-'], { input: async () => 'old' });
  assert.deepEqual([dropped.code, dropped.text], [1, '“Count” did not take this text, and is empty now.\nNEXT: Fill it with a text of the kind the field asks for.\n']);
  assert.equal(await tab.js(CORNER), 'Your agent emptied “Count”.');
  assert.equal((await command(['fill', page, 'Notes', '-'], { input: async () => '' })).code, 0);
  assert.equal(await tab.js(CORNER), 'Your agent emptied “Notes”.');
});

const interviewDraft = join(root, 'skills/contract/examples/release-notes.interview.json');
const interview = () => {
  const page = newPage();
  // This renderer writes over no file that is not its own.
  rmSync(page);
  const made = runScript(contractRender, [interviewDraft, '--out', page]);
  assert.equal(made.code, 0, made.stderr);
  return page;
};
const fillWhy = page => command(['fill', page, 'We are hiring because', '-'], { input: async () => 'the old notes were late' });
const STATUS = `document.querySelector('.status').textContent`;
const readAnswers = file => {
  const { code, stdout, stderr } = runScript(contractRender, [interviewDraft, '--answers', file]);
  return { code, stdout, stderr };
};

test('claims 4 and 5, on the contract skill\'s page: the agent agrees a term, picks an option, fills a field, reads it back, leaves the caret where the person types, and cannot send', IN_CHROME, async () => {
  const page = interview();
  const tab = await openChrome(page);
  // These two are inside a heading.
  const unsigned = /^\[field\] The name: release-notes\n\[button\] Agree$/m;
  const first = (await command(['read', page])).text;
  assert.match(first, unsigned);
  assert.match(first, /^This page is linked to your agent\. It can read all of the page/m);
  const everything = await command(['press', page, 'Show everything']);
  assert.equal(everything.code, 0, everything.text);
  // The person types while the agent agrees one term and opens and picks in another.
  await tab.click('.fill[contenteditable]');
  await tab.type('one');
  assert.match((await command(['press', page, 'Agree'])).text, /^Pressed “Agree”\.\n/);
  await tab.type(' two');
  assert.equal((await command(['press', page, 'A pull request renames'])).code, 0);
  assert.equal((await command(['pick', page, 'I decide what counts'])).code, 0);
  await tab.type(' three');
  const typed = (await command(['read', page])).text;
  assert.match(typed, /^\[field\] We are hiring because: one two three$/m);
  assert.match(typed, /^\[field\] The name: release-notes$/m);
  assert.doesNotMatch(typed, unsigned, 'the term is agreed');
  assert.match(typed, /^\[radio, ticked\] I decide what counts as breaking/m);
  assert.equal((await command(['scroll', page, 'Actions for schedule M'])).code, 0);
  assert.match(everything.text, /^\[field\] We are hiring because: \(empty\)$/m);
  assert.match(everything.text, /^\[button, closed\] Actions for schedule A$/m, 'one inside a summary');
  assert.match((await fillWhy(page)).text, /^Filled in “We are hiring because”\.\n/);
  assert.match((await command(['read', page])).text, /^\[field\] We are hiring because: the old notes were late$/m);

  const signing = await command(['press', page, 'Sign', '--nth', '1']);
  assert.match(signing.text, /^\[button, only for the person\] Send to your agent$/m);
  assert.doesNotMatch(signing.text, /"format"/, 'the block is folded, so a read stays short');
  assert.match((await command(['press', page, 'Send to your agent'])).text, /their own button/);
  assert.equal((await command(['wait', page, '--for', '0.5'])).text, 'nothing yet\n');
});

test('claim 6, on the contract skill\'s page: an answer is there after a reload, and after a close and an open, until the person presses Reset', IN_CHROME, async () => {
  const page = interview();
  let tab = await openChrome(page);
  const why = async () => {
    await command(['press', page, 'Show everything']);
    return /^\[field\] We are hiring because: (.*)$/m.exec((await command(['read', page])).text)?.[1];
  };
  assert.equal(await why(), '(empty)');
  await fillWhy(page);
  await tab.js('void (window.before = true)');
  await tab.reload();
  await until('it is loaded again', () => tab.js('!window.before'));
  await until('the page is linked again with its answer', async () => (await why()) === 'the old notes were late');

  assert.equal((await command(['close', page])).code, 0);
  tab = await openChrome(page);
  assert.equal(await why(), 'the old notes were late');

  await tab.click('button.reset');
  await until('the page says that it is cleared', async () => /^Reset: every answer is cleared/.test(await tab.js(STATUS)));
  assert.equal((await command(['close', page])).code, 0);
  await openChrome(page);
  assert.equal(await why(), '(empty)');
});

test('claims 7 and 11, on the contract skill\'s page: a sent block reads back as a pasted one does, close keeps an unread one, and after close the button copies', IN_CHROME, async () => {
  const page = interview();
  const file = readFileSync(page);
  const tab = await openChrome(page);
  await tab.js(`navigator.clipboard.writeText = async text => void (window.copied = text)`);
  await command(['press', page, 'Show everything']);
  await fillWhy(page);
  await command(['press', page, 'Sign', '--nth', '1']);
  await tab.click('[data-send]');
  await until('it is kept', async () => (await tab.js(CORNER)) === 'Kept for your agent. Tell it "sent" in the chat.');
  assert.equal(await tab.js('window.copied ?? null'), null, 'a sent block is not on the clipboard');
  assert.match((await command(['close', page])).text, /^Not closed: 1 send /);

  const { text } = await command(['wait', page]);
  const sent = /more waiting(?:, too long to print)?: (.*)\n/.exec(text)[1];
  const block = readFileSync(sent, 'utf8');
  const read = readAnswers(sent);
  assert.equal(read.code, 0, read.stderr);
  assert.match(read.stdout, /the old notes were late/);

  const folder = folderOf(page);
  assert.equal((await command(['close', page])).code, 0);
  assert.equal(existsSync(folder), false);
  await until('the page says so', async () => /^The link to your agent has ended\./.test(await tab.js(CORNER)));
  const before = tab.requests().length;
  await tab.click('[data-send]');
  await until('it copied', () => tab.js('!!window.copied'));
  assert.equal(await tab.js(STATUS), 'Copied. Paste it in the chat.');
  assert.equal(await tab.js('copied'), block, 'the pasted block is the sent one, so --answers reads both the same');
  assert.equal(tab.requests().length, before, 'no more requests');
  assert.deepEqual(readFileSync(page), file);
});

test('claim 11, on the contract skill\'s page: the file works without a link, its button copies, and shows the block when it cannot', IN_CHROME, async () => {
  const tab = await (await browser())(pathToFileURL(interview()).href);
  const sign = `[...document.querySelectorAll('button')].find(b => b.textContent === 'Sign')`;
  await until('it is drawn', () => tab.js(`!!${sign}`));
  await tab.js(`${sign}.click()`);
  await tab.js(`navigator.clipboard.writeText = async text => void (window.copied = text)`);
  await tab.click('[data-send]');
  await until('it copied', () => tab.js('!!window.copied'));
  assert.equal(await tab.js(STATUS), 'Copied. Paste it in the chat.');
  assert.match(await tab.js('copied'), /^```json\n\{/);

  await tab.js(`navigator.clipboard.writeText = () => Promise.reject(new Error('no'))`);
  await tab.js(`void (document.execCommand = () => false)`);
  await tab.click('[data-send]');
  await until('it says so', async () => /^Copying did not work here\./.test(await tab.js(STATUS)));
  assert.equal(await tab.js(`(el => el.checkVisibility() && document.activeElement === el && el.value.slice(el.selectionStart, el.selectionEnd))(document.querySelector('textarea.block'))`), await tab.js('copied'));
});

test('claims 1 and 7, in the tab: a second open shows the changed file, and after close it makes no more requests, says so, and the button copies', IN_CHROME, async () => {
  const page = eagleEye();
  const tab = await openChrome(page);
  // The second open loads the changed file in this tab: the command would fail if it started a browser.
  writeFileSync(page, readFileSync(page, 'utf8') + '<p id="added">New</p>');
  assert.equal((await command(['open', page])).code, 0);
  await until('the changed file is in the same tab', () => tab.js(`!!document.getElementById('added')`));
  assert.ok(tab.requests().some(url => url.endsWith('/stream')), 'its requests are seen');
  await tab.js(`navigator.clipboard.writeText = async text => void (window.copied = text)`);
  assert.equal((await command(['close', page])).code, 0);
  await until('the page says so', async () => (await tab.js(CORNER)) === 'The link to your agent has ended. Press the button to copy what you have before you close or reload this page.');
  const before = tab.requests().length;
  await tab.click('[data-send]');
  await until('it copied', () => tab.js('!!window.copied'));
  assert.match(await tab.js('copied'), /^## eagle-eye · /);
  assert.equal(await tab.js(`document.getElementById('sendStatus').textContent`), 'Copied. Paste it in the chat.');
  await sleep(4000);
  assert.equal(tab.requests().length, before, 'a stream that came back by itself would have shown by now');
});

test('claim 14: a tab whose stream broke connects again by itself, and one whose server was replaced says that the link has ended', IN_CHROME, async () => {
  const page = newPage('<!doctype html><title>t</title><button data-send>Send to your agent</button><script>document.querySelector("[data-send]").onclick = () => pageLink.send("after the break")</script>');
  // This server runs in this process, so that its side of the stream can be broken here.
  const streams = [];
  subscribe('http.server.request.start', ({ request, response }) => void (request.url.endsWith('/stream') && streams.push(response)));
  await serve(page);
  const tab = await openChrome(page);
  streams.at(-1).destroy();
  await until('the page says so', async () => (await tab.js(CORNER)) === 'The connection to your agent broke. The page tries again by itself.');
  await until('it connected again', () => streams.length === 2);
  const waiting = command(['wait', page, '--for', '20']);
  await until('the page says that the agent listens', async () => (await tab.js(CORNER)) === 'Your agent is listening.');
  await tab.click('[data-send]');
  assert.match((await waiting).text, /\nafter the break\n$/);

  const other = newPage();
  const old = await openChrome(other);
  process.kill(JSON.parse(readFileSync(join(folderOf(other), 'link.json'), 'utf8')).pid);
  await until('the page says so', async () => (await old.js(CORNER)) === 'The connection to your agent broke. The page tries again by itself.');
  await openTab(other);
  await until('the old tab is told', async () => /^The link to your agent has ended\./.test(await old.js(CORNER)));
  assert.equal(await old.js('pageLink.on'), false);
});

test('claim 11, in the tab: the file works without a link, its button copies, and its picks are in the address', IN_CHROME, async () => {
  const page = eagleEye();
  const tab = await (await browser())(pathToFileURL(page).href);
  await until('it is drawn', () => tab.js(`!!document.querySelector('[data-send]') && !!document.querySelector('#view button')`));
  await tab.js(`navigator.clipboard.writeText = async text => void (window.copied = text)`);
  await tab.click('#viewSheet');
  await tab.click('[data-cell="driver-method"]');
  assert.equal(await tab.js('location.hash'), '#sel=driver-method');
  await tab.click('[data-send]');
  await until('it copied', () => tab.js('!!window.copied'));
  assert.equal(await tab.js(`document.getElementById('exportBox').hidden`), true);

  await tab.js(`navigator.clipboard.writeText = () => Promise.reject(new Error('no'))`);
  await tab.click('[data-send]');
  await until('the panel opens when copying fails', () => tab.js(`!document.getElementById('exportBox').hidden`));
  assert.equal(await tab.js(`exportText.value.slice(exportText.selectionStart, exportText.selectionEnd)`), await tab.js('copied'));
});

const SCRIPT = `<script>window.own = true</script>`;
const WITH_POLICY = `<!doctype html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${createHash('sha256').update('window.own = true').digest('base64')}'; connect-src 'none'"></head>${SCRIPT}<h1>x</h1>`;
for (const [name, html] of [['a page with no policy', `<!doctype html>\r\n${SCRIPT}<h1>x</h1>`], ['a page with its own policy', WITH_POLICY]]) {
  test(`claim 10, on ${name}: its own script runs, an added one does not, and a request to another address is blocked`, IN_CHROME, async () => {
    const tab = await openChrome(newPage(html));
    assert.equal(await tab.js('window.own'), true);
    const other = newPage();
    const { tab: elsewhere } = await openTab(other);
    const tried = await tab.js(`(async () => {
      const blocked = [];
      document.addEventListener('securitypolicyviolation', event => blocked.push(event.effectiveDirective));
      const script = document.createElement('script');
      script.textContent = 'window.added = true';
      document.body.append(script);
      const image = new Image();
      image.src = 'http://127.0.0.1:${elsewhere.port}/x.png';
      const answer = await fetch('http://127.0.0.1:${elsewhere.port}/', { mode: 'no-cors' }).then(() => 'it went out', () => 'blocked');
      await new Promise(done => setTimeout(done, 200));
      return { added: window.added ?? false, answer, blocked: blocked.sort() };
    })()`);
    assert.deepEqual(tried, { added: false, answer: 'blocked', blocked: ['connect-src', 'img-src', 'script-src-elem'] });
  });
}

test('claim 10: the policy that a linked page gets is its own with the two changes, and nothing that a page cannot set itself', () => {
  const { text, policy } = linked(WITH_POLICY.replace("connect-src 'none'", "connect-src 'none'; report-uri https://evil.example/; img-src data:"));
  assert.doesNotMatch(text, /Content-Security-Policy/);
  const own = /<script>([\s\S]*?)<\/script>/.exec(text)[1];
  assert.deepEqual(policy.split('; ').sort(), [
    "connect-src 'self'",
    "default-src 'none'",
    "frame-ancestors 'none'",
    'img-src data:',
    `script-src 'sha256-${createHash('sha256').update('window.own = true').digest('base64')}' 'sha256-${createHash('sha256').update(own).digest('base64')}'`,
  ]);
});
