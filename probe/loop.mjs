// GRIM-694, throwaway: runs one browser test again and again, a few at a time, and prints what the first failures said.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const until = Date.now() + 27 * 60000;
let runs = 0, failed = 0, ended = 0;
const times = [];
await Promise.all(Array.from({ length: Number(process.env.LANES) }, async () => {
  while (Date.now() < until && failed < 4) {
    const t0 = Date.now();
    const c = spawn(process.execPath, ['--test', '--test-reporter=spec', 'tests/skill-pages-browser.test.mts'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d));
    const [code] = await once(c, 'close');
    if (code) ended++; runs++; times.push(Date.now() - t0);
    if (out.includes('PROBE unanswered') || /PROBE at once .*(Crashed|Dialog)/.test(out) || (code && /not within|earlier wait/.test(out))) { failed++; console.log(`==== run ${runs} ended with ${code} after ${Date.now() - t0} ms\n${out}`); }
  }
}));
times.sort((a, b) => a - b);
console.log(`TOTAL ${runs} runs, ${failed} failed, ${ended} ended with an error of any kind, median ${times[times.length >> 1]} ms, longest ${times.at(-1)} ms, lanes ${process.env.LANES}`);
