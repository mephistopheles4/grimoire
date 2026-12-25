// GRIM-671, throwaway: who has a dead parent here, and is a stranger taken for a child once its parent's number is given out again?
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

const list = () => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() })|$($_.Name)" }'], { encoding: 'utf8' });
  return r.stdout.trim().split(/\r?\n/).map(l => { const [pid, parent, at, name] = l.split('|'); return { pid: +pid, parent: +parent, at: +at, name }; });
};
const alive = pid => { try { return process.kill(pid, 0); } catch { return false; } };

const all = list();
const by = new Map(all.map(p => [p.pid, p]));
const orphans = all.filter(p => p.parent && (!by.has(p.parent) || by.get(p.parent).at > p.at));
console.log(`${all.length} programs, ${orphans.length} with a parent that has gone:`);
for (const p of orphans) console.log(`  ${p.name} ${p.pid}, parent was ${p.parent}${by.has(p.parent) ? ` (now ${by.get(p.parent).name}, started later)` : ''}`);
console.log('from this program up:');
for (let p = by.get(process.pid); p; p = by.get(p.parent)) { console.log(`  ${p.name} ${p.pid}, parent ${p.parent}${by.has(p.parent) ? '' : ' GONE'}`); if (orphans.includes(p)) break; }

// Orphans of my own: each is started by a program that then ends.
const sleeper = 'setTimeout(() => {}, 400000)';
const parentOf = `const c = require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(sleeper)}], { detached: true, stdio: 'ignore' }); c.unref(); console.log(process.pid + ' ' + c.pid);`;
const planted = new Map();
await Promise.all(Array.from({ length: 10 }, async () => {
  for (let i = 0; i < 6; i++) {
    const c = spawn(process.execPath, ['-e', parentOf], { stdio: ['ignore', 'pipe', 'inherit'] });
    let out = ''; c.stdout.on('data', d => (out += d));
    await once(c, 'close');
    const [dead, orphan] = out.trim().split(' ').map(Number);
    planted.set(dead, orphan);
  }
}));
console.log(`planted ${planted.size} orphans of my own`);

// Start programs until one is given a dead parent's number.
const holders = [];
let started = 0;
const until = Date.now() + 240000;
const seen = new Set();
let again = 0;
while (holders.length < 4 && Date.now() < until) {
  const batch = Array.from({ length: 16 }, () => spawn('ping.exe', ['-n', '300', '127.0.0.1'], { stdio: 'ignore' }));
  started += batch.length;
  for (const c of batch) {
    if (seen.has(c.pid)) again++;
    seen.add(c.pid);
    if (planted.has(c.pid) && alive(planted.get(c.pid)) && holders.length < 4) holders.push(c); else c.kill();
  }
  await sleep(20);
}
console.log(`${started} programs started, ${again} had a number an earlier one of them had; ${holders.length} got a dead parent's number`);
const rows = list();
holders.forEach((c, i) => {
  const orphan = planted.get(c.pid);
  const row = rows.find(r => r.pid === orphan), own = rows.find(r => r.pid === c.pid);
  console.log(`holder ${c.pid} started ${own?.at}, the stranger ${orphan} started ${row?.at}: listed as its child by number: ${row?.parent === c.pid}`);
  if (i < 3) {
    const r = spawnSync('taskkill.exe', ['/PID', String(c.pid), '/T', '/F'], { encoding: 'utf8' });
    console.log(`  taskkill /T said: ${(r.stdout + r.stderr).trim().replace(/\r?\n/g, ' / ')}`);
  } else c.kill();
});
await sleep(2000);
holders.forEach((c, i) => console.log(`${i < 3 ? 'taskkill /T' : 'control, ended alone'}: the stranger ${planted.get(c.pid)} still runs: ${alive(planted.get(c.pid))}`));
for (const pid of planted.values()) try { process.kill(pid, 'SIGKILL'); } catch {}
