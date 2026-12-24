import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const sleep = ms => new Promise(done => setTimeout(done, ms));
const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find(existsSync);
const server = http.createServer((_, response) => (response.setHeader('Content-Type', 'text/html'), response.end('<!doctype html><title>blank</title>'))).listen(0, '127.0.0.1');
await new Promise(done => server.once('listening', done));
const [how, sound] = process.argv.slice(2);
const audio = how === 'plain' ? 'true' : `{ echoCancellation: ${how === 'all' ? "'all'" : 'true'}, noiseSuppression: true, autoGainControl: true, channelCount: 1 }`;
const play = sound === 'none' ? 'const c = undefined;' : `const c = new AudioContext(${sound === 'nodevice' ? "{ sinkId: { type: 'none' } }" : ''}); c.createMediaStreamSource(s).connect(c.destination); await Promise.race([c.resume(), new Promise(done => setTimeout(done, 2000))]);`;
for (const round of [1, 2]) {
  const profile = mkdtempSync(join(tmpdir(), 'control-'));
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
  for (const ask of [1, 2, 3]) {
    const expression = `Promise.race([navigator.mediaDevices.getUserMedia({ audio: ${audio} }).then(async s => { const got = JSON.stringify(s.getTracks()[0].getSettings().echoCancellation); ${play} const was = c?.state; await new Promise(done => setTimeout(done, 500)); s.getTracks().forEach(t => t.stop()); c?.close(); return 'given, canceller ' + got + ', sound ' + was; }, e => e.name), new Promise(done => setTimeout(done, 12000, 'NO ANSWER in 12 s'))])`;
    console.log(`CONTROL ${how} ${sound} chrome ${round} ask ${ask}: ${(await tell('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId)).result?.value}`);
  }
  child.kill('SIGKILL');
}
process.exit(0);
