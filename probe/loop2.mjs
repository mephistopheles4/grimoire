// GRIM-694, throwaway: the fixed file under the load that broke its cleanup before. Prints each failure's reason.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
const until = Date.now() + 12 * 60000;
const count = { whole: [0, 0], one: [0, 0] };
await Promise.all(Array.from({ length: 6 }, async (_, lane) => {
  const kind = lane < 2 ? 'whole' : 'one';
  while (Date.now() < until) {
    const c = spawn(process.execPath, ['--test', '--test-reporter=spec', ...(kind === 'one' ? ['--test-name-pattern=Open in your browser'] : []), 'tests/skill-pages-browser.test.mts'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; c.stdout.on('data', d => (out += d)); c.stderr.on('data', d => (out += d));
    const [code] = await once(c, 'close');
    count[kind][0]++;
    if (code) { count[kind][1]++; console.log(`==== ${kind} ended with ${code}\n${out.slice(out.indexOf('failing tests')).slice(0, 2500)}`); }
  }
}));
console.log(`TOTAL whole file: ${count.whole[0]} runs, ${count.whole[1]} failed; the one test: ${count.one[0]} runs, ${count.one[1]} failed`);
