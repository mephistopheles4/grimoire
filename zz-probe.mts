import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { run } from './brigade/service/processes.ts';
const PS = join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const code = (pid: number) => { try { process.kill(pid, 0); return 'alive'; } catch (e) { return (e as NodeJS.ErrnoException).code!; } };
const ask = (pid: number) => run([PS, '-NoProfile', '-NonInteractive', '-Command', `$p = Get-Process -Id ${pid} -ErrorAction Stop; [Console]::OutputEncoding = [Text.Encoding]::UTF8; ([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds(); $p.Path`], { timeoutMs: 20000 });
const node = (js: string) => spawn(process.execPath, ['-e', js], { stdio: 'ignore' });
const tally = new Map<string, number>();
const add = (k: string) => tally.set(k, (tally.get(k) ?? 0) + 1);
async function trial(mode: string, delay: number) {
  const child = node('setInterval(() => {}, 1000)');
  await new Promise(done => child.once('spawn', done));
  const pid = child.pid!, from = performance.now();
  let exited = 0;
  child.once('exit', () => (exited = performance.now() - from));
  const asked = ask(pid);
  setTimeout(() => child.kill('SIGKILL'), delay);
  if (delay === 0) child.kill('SIGKILL');
  const ran = await asked;
  const at = performance.now() - from, first = code(pid), exitedThen = exited;
  const [start, path] = ran?.exitCode === 0 ? ran.stdout.split(/\r?\n/) : [];
  const facts = start && path ? 'facts' : start ? 'no path' : 'no answer';
  add(`${mode}: ${facts}, then ${first}, exit ${exitedThen ? 'told' : 'not told'}`);
  if (facts !== 'facts' && first !== 'ESRCH') {
    const seen: string[] = [`${first}@0`];
    for (let last = first, t0 = performance.now(); performance.now() - t0 < 2000 && last !== 'ESRCH'; await sleep(1)) { const now = code(pid); if (now !== last) seen.push(`${now}@${(performance.now() - t0).toFixed(0)}`); last = now; }
    const who = code(pid) === 'ESRCH' ? '' : ((await run([join(process.env.SystemRoot!, 'System32', 'tasklist.exe'), '/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { timeoutMs: 20000 }))?.stdout.trim() ?? '');
    console.log('PROBE', mode, JSON.stringify({ delay: Math.round(delay), answered: Math.round(at), exited: Math.round(exitedThen), exitedLater: Math.round(exited), facts, exitCode: ran?.exitCode, stdout: ran?.stdout, stderr: ran?.stderr.replace(/\s+/g, ' ').slice(0, 160), seen, who }));
  }
  child.kill('SIGKILL');
}
for (const [mode, side, noisy, count, spread] of [['quiet, killed at once', 1, false, 60, 0], ['busy, killed at once', 8, true, 400, 0], ['busy, killed at any time', 8, true, 800, 1500], ['quiet, killed at any time', 2, false, 200, 600]] as const) {
  let isOn = noisy, left: number = count;
  const churn = noisy ? Array.from({ length: 4 }, async () => { while (isOn) await new Promise(done => node('').once('exit', done)); }) : [];
  await Promise.all(Array.from({ length: side }, async () => { while (left-- > 0) await trial(mode, spread ? Math.random() * spread : 0); }));
  isOn = false;
  await Promise.all(churn);
}
for (const [k, n] of tally) console.log('TALLY', n, k);
