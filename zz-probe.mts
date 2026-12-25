import { spawn } from 'node:child_process';
import { runningAs as fixed } from './brigade/service/processes.ts';
import { runningAs as old } from './brigade/service/processes-old.ts';
const node = (js: string) => spawn(process.execPath, ['-e', js], { stdio: 'ignore' });
const tally = new Map<string, number>();
let isOn = true, left = 2400;
const churn = Array.from({ length: 4 }, async () => { while (isOn) await new Promise(done => node('').once('exit', done)); });
await Promise.all(Array.from({ length: 8 }, async () => {
  while (left-- > 0) {
    const [name, asks] = left % 2 ? ['old', old] as const : ['fixed', fixed] as const;
    const child = node('setInterval(() => {}, 1000)');
    await new Promise(done => child.once('spawn', done));
    const asked = asks(child.pid!);
    child.kill('SIGKILL');
    const said = await asked;
    const k = `${name}: ${typeof said === 'string' ? said : 'named'}`;
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
}));
isOn = false;
await Promise.all(churn);
for (const [k, n] of [...tally].sort()) console.log('TALLY', n, k);
