import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const sleep = ms => new Promise(done => setTimeout(done, ms));
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(existsSync);
const server = http.createServer((_, r) => (r.setHeader('Content-Type', 'text/html'), r.end('<!doctype html><title>blank</title>'))).listen(0, '127.0.0.1');
await new Promise(done => server.once('listening', done));
const HELP = `
  const log = []; const t0 = performance.now(); const say = w => log.push(Math.round(performance.now() - t0) + 'ms ' + w);
  const wait = ms => new Promise(d => setTimeout(d, ms));
  const media = (e, m = navigator.mediaDevices) => m.getUserMedia({ audio: { echoCancellation: e, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const ask = async (name, e, ms, m) => { const p = media(e, m); const s = await Promise.race([p.catch(x => x.name), wait(ms)]); say(name + ' ' + e + ': ' + (s?.getTracks ? 'GIVEN ' + s.getTracks()[0].getSettings().echoCancellation : s ?? 'no answer')); p.then(() => s || say(name + ' answered late'), () => {}); return s?.getTracks ? s : undefined; };
  const stop = s => s?.getTracks().forEach(t => t.stop());
  const play = async (name, s) => { const c = new AudioContext(); c.onerror = () => say(name + ' ERROR'); c.onstatechange = () => say(name + ' state ' + c.state); if (s) c.createMediaStreamSource(s).connect(c.destination); await Promise.race([c.resume(), wait(3000)]); await wait(2000); const at = c.currentTime; await wait(500); say(name + ' is ' + c.state + (c.currentTime > at ? ' moving' : ' still')); return c; };
`;
const CASES = {
  'A true while all hangs': `stop(await ask('1', 'all', 8000)); await wait(300); stop(await ask('2', 'all', 3000)); stop(await ask('3', true, 8000));`,
  'B true in a frame while all hangs': `stop(await ask('1', 'all', 8000)); await wait(300); await ask('2', 'all', 3000); const f = document.createElement('iframe'); f.src = '/'; const on = new Promise(d => f.onload = d); document.body.append(f); await on; stop(await ask('3 frame', true, 8000, f.contentWindow.navigator.mediaDevices));`,
  'C true after all': `stop(await ask('1', 'all', 8000)); await wait(300); stop(await ask('2', true, 8000)); await wait(300); stop(await ask('3', true, 8000));`,
  'D the sound, all, then true in a new sound': `const s = await ask('1', 'all', 8000); const c = await play('sound 1', s); stop(s); c.close(); const u = await ask('2', true, 8000); const d = await play('sound 2', u); stop(u); d.close();`,
  'E all after 6 s': `stop(await ask('1', 'all', 8000)); await wait(6000); stop(await ask('2', 'all', 8000));`,
  'F all while the first is live': `const s = await ask('1', 'all', 8000); await ask('2', 'all', 8000); stop(s);`,
  'G the sound with true': `const u = await ask('1', true, 8000); const d = await play('sound', u); stop(u); d.close(); stop(await ask('2', true, 8000));`,
  'H the sound resumed after an error': `const s = await ask('1', 'all', 8000); const c = await play('sound', s); await Promise.race([c.resume().then(() => say('resumed'), x => say('resume ' + x.name)), wait(3000)]); await wait(1500); say('then ' + c.state);`,
  'I true, then all': `stop(await ask('1', true, 8000)); await wait(300); stop(await ask('2', 'all', 8000)); await wait(300); stop(await ask('3', 'all', 3000));`,
};
async function run(name, code) {
  const profile = mkdtempSync(join(tmpdir(), 'try-'));
  const child = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let lines;
  while (!lines?.[1]) { await sleep(200); try { lines = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await new Promise(done => (socket.onopen = done));
  let last = 0;
  const tell = (method, params = {}, sessionId) => new Promise(done => { const id = ++last; socket.addEventListener('message', ({ data }) => { const m = JSON.parse(data); if (m.id === id) done(m.result ?? m.error); }); socket.send(JSON.stringify({ id, method, params, sessionId })); });
  const { targetId } = await tell('Target.createTarget', { url: `http://127.0.0.1:${server.address().port}/` });
  const { sessionId } = await tell('Target.attachToTarget', { targetId, flatten: true });
  await sleep(1500);
  const answer = await tell('Runtime.evaluate', { expression: `(async () => { ${HELP} ${code} await wait(500); return log.join(' | '); })()`, awaitPromise: true, returnByValue: true }, sessionId);
  console.log(`TRY ${name}: ${answer.result?.value ?? JSON.stringify(answer)}`);
  child.kill('SIGKILL');
}
for (const round of [1, 2]) for (const [name, code] of Object.entries(CASES)) await run(`${round} ${name}`, code);
process.exit(0);
