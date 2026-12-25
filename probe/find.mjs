// GRIM-671, throwaway: as reach.mjs, but it ends as soon as the planted file has the number, and leaves that file running. So
// this step is over, and GitHub has its result, before the watch ends anything.
import { spawn, spawnSync } from 'node:child_process';
import { openSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const at = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)|$($_.ParentProcessId)|$($_.Name)" }'], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).map(l => l.split('|'));
const wanted = Number(at.find(p => p[2] === 'wininit.exe')[1]);
if (at.some(p => Number(p[0]) === wanted)) { console.log(`${wanted} is taken by ${at.find(p => Number(p[0]) === wanted)[2]}`); process.exit(3); }
const url = name => new URL(name, import.meta.url).href;
const args = ['--import', url('./gate.mjs'), '--import', url('../scripts/lib/hang-watch.mts'), fileURLToPath(url('./planted.test.mjs'))];
const env = { ...process.env, WANTED: String(wanted), GRIMOIRE_TEST_QUIET_MS: '20000' };
const said = openSync('said.txt', 'a');
const t0 = Date.now();
let starts = 0, open = 0;
const more = () => {
  while (open < 12 && Date.now() - t0 < 150000) {
    const c = spawn(process.execPath, args, { env, stdio: ['ignore', said, said], detached: true, windowsHide: true });
    starts++; open++;
    if (c.pid === wanted) { console.log(`start ${starts} was given ${wanted}, after ${Date.now() - t0} ms`); process.exit(0); }
    c.on('close', () => { open--; more(); });
  }
  if (!open) { console.log(`${starts} starts, and ${wanted} was never given`); process.exit(3); }
};
more();
