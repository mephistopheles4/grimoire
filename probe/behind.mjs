// GRIM-694, throwaway: how long a tab behind another takes to answer on a busy machine, with and without the flags of web.test.mts.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
const FLAGS = ['--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling'];
const pause = ms => new Promise(done => setTimeout(done, ms));
const cores = availableParallelism();
const LIMIT = 90000;
async function round(name, flags, load, ms) {
  const profile = mkdtempSync(join(tmpdir(), 'behind-'));
  const child = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--disable-features=BackForwardCache', '--no-sandbox', '--no-first-run', ...flags, '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  const file = join(profile, 'DevToolsActivePort');
  let lines = [];
  while (!lines[1]) { await pause(100); if (existsSync(file)) lines = readFileSync(file, 'utf8').split(/\r?\n/); }
  const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await new Promise(done => (socket.onopen = done));
  let last = 0; const asked = new Map();
  socket.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { asked.get(m.id)?.(m); asked.delete(m.id); } };
  const ask = (method, params = {}, sessionId) => { const id = ++last; const a = new Promise(done => asked.set(id, done)); socket.send(JSON.stringify({ id, method, params, sessionId })); return a; };
  const tabs = [];
  for (let i = 0; i < 3; i++) {
    const { result: context } = await ask('Target.createBrowserContext');
    const { result: { targetId } } = await ask('Target.createTarget', { url: `data:text/html,<title>GRIM${i}</title><p>${i}`, ...context });
    tabs.push((await ask('Target.attachToTarget', { targetId, flatten: true })).result.sessionId);
  }
  await pause(3000);
  const { result: { processInfo } } = await ask('SystemInfo.getProcessInfo');
  const ids = processInfo.filter(p => p.type === 'renderer').map(p => p.id);
  const classes = execFileSync('powershell', ['-NoProfile', '-Command', `Get-Process -Id ${ids.join(',')} | ForEach-Object { $_.Id.ToString() + '=' + $_.PriorityClass }`], { encoding: 'utf8' }).trim().split(/\s+/).join(' ');
  const burners = Array.from({ length: load }, () => spawn(process.execPath, ['-e', 'for (;;);'], { stdio: 'ignore' }));
  const slowest = [0, 0, 0], count = [0, 0, 0], late = [0, 0, 0], end = Date.now() + ms;
  await Promise.all(tabs.map(async (tab, i) => {
    while (Date.now() < end) {
      const t = Date.now();
      const got = await Promise.race([ask('Runtime.evaluate', { expression: '1' }, tab), pause(LIMIT).then(() => null)]);
      slowest[i] = Math.max(slowest[i], Date.now() - t); count[i]++;
      if (!got) { late[i]++; break; }
      await pause(20);
    }
  }));
  console.log(`ROUND ${name}, ${load} busy programs on ${cores} cores | answers ${count} | slowest ms ${slowest} | never in ${LIMIT} ms: ${late} (the first two tabs are behind) | renderers ${classes}`);
  for (const b of burners) b.kill();
  child.kill(); await pause(1500);
}
for (const load of [cores, cores * 2, cores * 4]) for (const [name, flags] of [['as now', []], ['with the flags', FLAGS]]) await round(name, flags, load, 75000);
for (const [name, flags] of [['as now', []], ['with the flags', FLAGS], ['as now', []]]) await round(name, flags, cores * 8, 75000);
process.exit(0);
