// GRIM-671, throwaway: starts a planted test file until Windows gives it the number that the parent of wininit had. Then the
// repository's own hang watch ends that file. Does it take the runner with it?
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const list = () => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)" }'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).map(l => { const [pid, parent, name] = l.split('|'); return { pid: +pid, parent: +parent, name }; });
const thread = 'scripts/lib/hang-watch-thread.mts';
if (process.env.VARIANT === 'told') {
  const text = readFileSync(thread, 'utf8'), kill = "process.kill(pid, 'SIGKILL');";
  if (!text.includes(kill)) throw new Error('no kill to replace');
  writeFileSync(thread, text.replace(kill, "if (pid === process.pid) process.kill(pid, 'SIGKILL'); else writeSync(2, `would end ${pid}\\n`);"));
}
const at = list();
const top = at.find(p => p.name === 'wininit.exe');
if (at.some(p => p.pid === top.parent)) throw new Error('the parent of wininit is there');
console.log(`${process.env.VARIANT}: ${at.length} programs; wininit ${top.pid}, whose parent was ${top.parent}`);
const here = name => fileURLToPath(new URL(name, import.meta.url));
const args = ['--import', new URL('./gate.mjs', import.meta.url).href, '--import', new URL('../scripts/lib/hang-watch.mts', import.meta.url).href, here('./planted.test.mjs')];
const env = { ...process.env, WANTED: String(top.parent), GRIMOIRE_TEST_QUIET_MS: '4000' };
const t0 = Date.now();
let starts = 0, hit;
const pids = new Set();
await new Promise(done => {
  let open = 0;
  const more = () => {
    while (!hit && open < 12 && Date.now() - t0 < 330000) {
      const c = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
      starts++; open++; pids.add(c.pid);
      let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d));
      if (c.pid === top.parent) { hit = starts; console.log(`start ${starts} was given ${c.pid}, after ${Date.now() - t0} ms`); }
      c.on('close', code => { open--; if (c.pid === top.parent) console.log(`it ended with ${code}, and said:\n${out}`); more(); });
    }
    if (!open) done();
  };
  more();
});
console.log(`${starts} starts, ${pids.size} numbers, the highest ${Math.max(...pids)}; the number was ${hit ? 'given' : 'never given'}`);
console.log('the runner still runs:', list().filter(p => /^Runner\.|hosted-compute/.test(p.name)).map(p => `${p.name} ${p.pid}`).join(', ') || 'NO');
if (!hit) process.exitCode = 3;
