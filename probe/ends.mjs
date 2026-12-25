// GRIM-694, throwaway: what Chrome does with a call to a page that crashed, was closed, is moving or shows a dialog.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const profile = mkdtempSync(join(tmpdir(), 'ends-'));
const child = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--disable-features=BackForwardCache', '--no-sandbox', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const pause = ms => new Promise(done => setTimeout(done, ms));
const file = join(profile, 'DevToolsActivePort');
let lines = [];
while (!lines[1]) { await pause(100); if (existsSync(file)) lines = readFileSync(file, 'utf8').split(/\r?\n/); }
const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
await new Promise(done => (socket.onopen = done));
let last = 0; const asked = new Map(); let events = [];
socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { asked.get(m.id)?.(m); asked.delete(m.id); } else if (/Target\.|Inspector\.|Page\.javascript/.test(m.method)) events.push(m.method + ' ' + JSON.stringify(m.params).slice(0, 140)); };
const ask = (method, params = {}, sessionId) => { const id = ++last; const a = new Promise(done => asked.set(id, done)); socket.send(JSON.stringify({ id, method, params, sessionId })); return Promise.race([a.then(m => m.error ? 'REFUSED ' + m.error.message : m.result), pause(8000).then(() => 'NO ANSWER in 8 s')]); };
const show = x => typeof x === 'string' ? x : JSON.stringify(x).slice(0, 160);
const server = http.createServer((q, r) => { if (q.url === '/never') return; r.setHeader('content-type', 'text/html'); r.end('<p>page</p>'); });
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
console.log('version', show(await ask('Browser.getVersion')));
await ask('Target.setDiscoverTargets', { discover: true });
const page = async () => { const { targetId } = await ask('Target.createTarget', { url: base + '/' }); const { sessionId } = await ask('Target.attachToTarget', { targetId, flatten: true }); await ask('Page.enable', {}, sessionId); await ask('Runtime.enable', {}, sessionId); await pause(500); return { targetId, sessionId }; };
const one = s => ask('Runtime.evaluate', { expression: '1+1', awaitPromise: true, returnByValue: true }, s);
const slow = s => ask('Runtime.evaluate', { expression: 'new Promise(() => {})', awaitPromise: true }, s);
for (const [name, act] of [
  ['crashed, call sent before', async p => { const waiting = slow(p.sessionId); void ask('Page.crash', {}, p.sessionId); return waiting; }],
  ['crashed, call sent after', async p => { void ask('Page.crash', {}, p.sessionId); await pause(2000); return one(p.sessionId); }],
  ['closed, call sent before', async p => { const waiting = slow(p.sessionId); void ask('Target.closeTarget', { targetId: p.targetId }); return waiting; }],
  ['closed, call sent after', async p => { await ask('Target.closeTarget', { targetId: p.targetId }); await pause(500); return one(p.sessionId); }],
  ['moved, call sent before', async p => { const waiting = slow(p.sessionId); void ask('Page.navigate', { url: base + '/two' }, p.sessionId); return waiting; }],
  ['moved, call sent at once after', async p => { void ask('Page.navigate', { url: base + '/two' }, p.sessionId); return one(p.sessionId); }],
  ['moving to an address that never answers', async p => { void ask('Page.navigate', { url: base + '/never' }, p.sessionId); await pause(500); return one(p.sessionId); }],
  ['shows a dialog', async p => { void ask('Runtime.evaluate', { expression: 'alert(1)' }, p.sessionId); await pause(500); return one(p.sessionId); }],
]) { const p = await page(); events = []; const t = Date.now(); const got = await act(p); console.log(`CASE ${name}: ${show(got)} (${Date.now() - t} ms)\n   events: ${events.join('\n           ') || 'none'}`); }
child.kill(); process.exit(0);
